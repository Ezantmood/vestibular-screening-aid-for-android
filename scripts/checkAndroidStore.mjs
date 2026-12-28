import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';

// Exercise the production Android JS layer with an in-memory substitute for
// native storage. Optionally write the v1 chart using the original submission.
const dir = resolve('artifacts/test-vault/android');
await mkdir(dir, { recursive: true });
const shim = `
 const disk=globalThis.testStorage;
 export const Paths={document:'doc'};
 export class File{
  constructor(_,name){this.name=name}
  get exists(){return disk.files.has(this.name)}
  async bytes(){return new TextEncoder().encode(disk.files.get(this.name))}
 }
 export async function deleteItemAsync(key){disk.keys.delete(key)}
 export async function getItemAsync(key){return disk.keys.get(key)??null}
 export async function setItemAsync(key,value){disk.keys.set(key,value)}
 export function requireOptionalNativeModule(){
 return {async writeClinicVault(text){
   if(disk.fail)throw Error('No space');
   disk.files.set('clinic-vault-v1.bin',text);
 }}
 }
 export async function deleteTemporaryFile(){}
`;
const disk = { files: new Map(), keys: new Map(), fail: false };
globalThis.testStorage = disk;
let serial = 0;
async function compile(location, output) {
  const root = resolve(location);
  const module = resolve(dir, output + '.mjs');
  await build({
    stdin: {
      contents:
        "export * from './src/clinic/vault'; export {ensureProfile,ownedPatients,visibleSessions} from './src/clinic/rules'; export {defaultSettings} from './src/clinic/types';" +
        (output === 'reader' ? "export {noteTarget} from './src/clinic/androidRecords';" : ''),
      resolveDir: root,
      loader: 'ts',
    },
    tsconfigRaw: {},
    platform: 'node',
    format: 'esm',
    bundle: true,
    outfile: module,
    nodePaths: [resolve('node_modules')],
    plugins: [
      {
        name: 'volatile-storage',
        setup(builder) {
          builder.onResolve(
            {
              filter:
                /^(expo|expo-file-system|expo-secure-store|\.\.\/camera\/temporaryRecording)$/,
            },
            () => ({ path: 'storage', namespace: 'fixture' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            contents: shim,
            loader: 'js',
          }));
        },
      },
    ],
  });
  return () => import(pathToFileURL(module).href + '?fresh=' + serial++);
}
const original = process.argv[2];
const before = await compile(original ?? '.', 'writer'),
  after = await compile('.', 'reader');
const first = await before();
const time = new Date().toISOString();
const name = 'clinic-vault-v1.bin';
const a = 'admin',
  b = 'doctor';
const old = await first.updateVault((data) => {
  for (const uid of [a, b]) {
    data.profiles = first.ensureProfile(data.profiles, uid, uid + '@example.invalid');
    data.settingsByUid[uid] = { ...first.defaultSettings(), language: uid === a ? 'en' : 'vi' };
    data.patients.push({
      id: uid,
      ownerUid: uid,
      name: 'Fictional ' + uid,
      birthDate: '1980-11-16',
      sex: 'unspecified',
      externalId: 'T-' + uid,
      notes: 'test',
      createdAt: time,
      updatedAt: time,
      deletedAt: null,
    });
    data.sessions.push({
      id: 'run-' + uid,
      ownerUid: uid,
      patientId: uid,
      testId: 'smooth-pursuit',
      createdAt: time,
      quality: 'INVALID',
      rows: [],
      trace: [],
      clinicianNote: 'Synthetic',
      deviceModel: 'Fixture',
      durationMs: 10000,
      fps: null,
      npcCm: null,
    });
    first.audit(data, { at: time, uid, action: 'login', detail: '' });
  }
});
const previous = disk.files.get(name);
assert(!previous.includes('Fictional'));
assert(disk.keys.has('clinic-vault-key-v1'));
const next = await after();
assert.deepEqual(await next.readVault(), old);
assert.deepEqual(
  next.ownedPatients(old.patients, 'clinician', b).map((p) => p.id),
  [b],
);
assert.deepEqual(
  next.visibleSessions(old.sessions, 'clinician', b).map((s) => s.id),
  ['run-doctor'],
);
assert.equal(next.visibleSessions(old.sessions, 'admin', a).length, 2);
// This only checks ownership and identity. Camera eligibility is still checked separately.
const visit = old.sessions.find((s) => s.ownerUid === b);
assert.equal(next.noteTarget(old, b, visit), visit);
assert.equal(next.noteTarget(old, a, visit), undefined);
for (const change of [
  (data) => {
    data.sessions.pop();
  },
  (data) => {
    data.sessions.push({ ...visit });
  },
  (data) => {
    data.sessions[1].patientId = null;
  },
  (data) => {
    data.sessions[1].clinicianNote = 'newer';
  },
  (data) => {
    data.sessions[1].testId = 'npc';
  },
  (data) => {
    data.patients[1].ownerUid = a;
  },
  (data) => {
    data.patients[1].deletedAt = time;
  },
  (data) => {
    data.settingsByUid[b].demoMode = true;
  },
  (data) => {
    data.profiles.pop();
  },
]) {
  const fresh = structuredClone(old);
  change(fresh);
  assert.equal(next.noteTarget(fresh, b, visit), undefined);
}
disk.fail = true;
await assert.rejects(
  next.updateVault((v) => {
    v.patients = [];
  }),
);
assert.equal(disk.files.get(name), previous);
disk.fail = false;
await Promise.all([
  next.updateVault((data) => {
    data.patients[0].notes = 'change';
  }),
  next.updateVault((data) => {
    data.settingsByUid[b].confirmationSound = true;
    data.settingsByUid[b].navigationSound = true;
    data.settingsByUid[b].reduceMotion = true;
  }),
]);
const current = await (await after()).readVault();
assert.equal(current.patients[0].notes, 'change');
assert.equal(current.settingsByUid[b].confirmationSound, true);
assert.equal(current.settingsByUid[b].navigationSound, true);
assert.equal(current.settingsByUid[b].reduceMotion, true);
assert.equal(current.settingsByUid[a].navigationSound, undefined);
assert.equal(current.settingsByUid[a].reduceMotion, undefined);
const copy = disk.files.get(name);
const savedKey = disk.keys.get('clinic-vault-key-v1');
disk.keys.clear();
await assert.rejects((await after()).updateVault(() => {}));
assert.equal(disk.keys.size, 0);
assert.equal(disk.files.get(name), copy);
disk.keys.set('clinic-vault-key-v1', savedKey);
disk.files.set(name, 'unreadable');
await assert.rejects((await after()).updateVault(() => {}));
assert.equal(disk.files.get(name), 'unreadable');
disk.files.delete(name);
disk.files.set(name + '.bak', copy);
await assert.rejects((await after()).updateVault(() => {}));
assert(!disk.files.has(name));
disk.files.delete(name + '.bak');
disk.files.set(name, copy);
await (await after()).wipeClinicalData(b);
const kept = await (await after()).readVault();
assert.deepEqual(
  kept.patients.map((p) => p.id),
  [a],
);
assert.deepEqual(
  kept.sessions.map((s) => s.ownerUid),
  [a],
);
assert.equal(kept.settingsByUid[a].language, 'en');
console.log(
  'Android v1 vault JS round trip passed',
  original ? 'using the submitted writer' : 'using the current writer',
);
console.log(
  'Two accounts, roles, history, updates, failed write, missing key, bad ciphertext, interrupted recovery and scoped wipe. Native storage and in-place APK update are not exercised.',
);
