import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

// Public certificate fingerprints, in upgrade order. Never package the keystore.
const previous = 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c';
const current = '71ba51c5ed7c1a709b608ebf55b0c53890e4e982eef3704bb2b5160e47babf4b';

export function buildTools() {
  const sdk =
    process.env.ANDROID_HOME ??
    process.env.ANDROID_SDK_ROOT ??
    resolve(homedir(), 'Library/Android/sdk');
  const root = resolve(sdk, 'build-tools');
  const version = readdirSync(root)
    .filter((entry) =>
      ['aapt', 'apksigner', 'zipalign'].every((name) => existsSync(resolve(root, entry, name))),
    )
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1);
  assert.ok(version, 'Android build-tools missing');
  return resolve(root, version);
}

function signer(...args) {
  return execFileSync(resolve(buildTools(), 'apksigner'), args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

export function checkLineage(file) {
  const report = signer('lineage', '--in', file, '--print-certs');
  const certs = Array.from(
    report.matchAll(/in lineage certificate SHA-256 digest: ([a-f0-9]+)/g),
    (match) => match[1],
  );
  assert.deepEqual(certs, [previous, current], 'Unexpected signing certificate history');
  const legacy = report.split('Signer #2')[0];
  assert.match(legacy, /Has installed data capability\s*:\s*true/);
  for (const capability of ['shared UID', 'permission', 'rollback', 'auth']) {
    assert.match(legacy, new RegExp('Has ' + capability + ' capability *: *false'));
  }
}

export function signClinic(input, output) {
  const dir = resolve(homedir(), '.config/vestibular-screening-aid/signing');
  const lineage = resolve(dir, 'lineage');
  const store = resolve(dir, 'clinic.p12');
  const pass = resolve(dir, 'pass');
  for (const path of [dir, store, pass, lineage])
    assert.equal(statSync(path).mode & 0o077, 0, 'Signing material must be private');
  checkLineage(lineage);
  // minSdk 33. Use only the new signer and include the already-authorized lineage
  // in v3. No v1/v2 fallback, shared debug key or detached v4 sidecar.
  signer(
    'sign',
    '--ks',
    store,
    '--ks-key-alias',
    'clinic',
    '--ks-pass',
    'file:' + pass,
    '--lineage',
    lineage,
    '--rotation-min-sdk-version',
    '28',
    '--v1-signing-enabled',
    'false',
    '--v2-signing-enabled',
    'false',
    '--v3-signing-enabled',
    'true',
    '--v4-signing-enabled',
    'false',
    '--out',
    output,
    input,
  );
}

export function verifyClinicSignature(apk) {
  const report = signer('verify', '--verbose', '--print-certs', apk);
  assert.match(report, /Verified using v3 scheme .*: true/);
  assert.match(report, /Number of signers: 1\b/);
  assert.ok(
    report.includes('Signer #1 certificate SHA-256 digest: ' + current),
    'Wrong APK signer',
  );
  checkLineage(apk);
  execFileSync(resolve(buildTools(), 'zipalign'), ['-c', '-P', '16', '4', apk]);
  console.log('Verified release signer, data-preserving signing lineage and APK alignment.');
}
