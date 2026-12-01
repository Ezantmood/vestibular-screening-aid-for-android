import { requireOptionalNativeModule } from 'expo';
import { bytesToUtf8 } from '@noble/ciphers/utils.js';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { decryptJson, encryptJson, newVaultKey } from './crypto';
import { deleteTemporaryFile } from '../camera/temporaryRecording';
import { emptyVault, type AuditEvent, type VaultData } from './types';
import { isPurged } from './rules';

const KEY = 'clinic-vault-key-v1';
const nativeVault = requireOptionalNativeModule<{
  writeClinicVault?: (ciphertext: string) => Promise<void>;
}>('ExpoCamera2HighSpeed');
let chain: Promise<unknown> = Promise.resolve();
let keyTask: Promise<string> | null = null;

function keyHex(): Promise<string> {
  if (!keyTask) {
    keyTask = SecureStore.getItemAsync(KEY)
      .then(async (existing) => {
        if (existing) return existing;
        const created = newVaultKey();
        await SecureStore.setItemAsync(KEY, created);
        return created;
      })
      .catch((error: unknown) => {
        keyTask = null;
        throw error;
      });
  }
  return keyTask;
}

function purgeExpired(data: VaultData) {
  const now = Date.now();
  const expired = new Set(
    data.patients.filter((patient) => isPurged(patient, now)).map((patient) => patient.id),
  );
  if (expired.size === 0) return;
  data.patients = data.patients.filter((patient) => !expired.has(patient.id));
  data.sessions = data.sessions.filter(
    (session) => session.patientId === null || !expired.has(session.patientId),
  );
}

function vaultFile(): File {
  return new File(Paths.document, 'clinic-vault-v1.bin');
}

async function loadVault(): Promise<{ data: VaultData; writable: boolean }> {
  const file = vaultFile();
  if (!file.exists) return { data: emptyVault(), writable: true };
  try {
    const stored = await file.bytes();
    if (stored.byteLength === 0) return { data: emptyVault(), writable: false };
    const json = decryptJson(await keyHex(), bytesToUtf8(stored).trim());
    const parsed = JSON.parse(json) as VaultData;
    if (parsed.version !== 1 || !parsed || typeof parsed !== 'object') {
      return { data: emptyVault(), writable: false };
    }
    const data: VaultData = {
      version: 1,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
      patients: Array.isArray(parsed.patients) ? parsed.patients : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
      settingsByUid:
        parsed.settingsByUid && typeof parsed.settingsByUid === 'object'
          ? parsed.settingsByUid
          : {},
    };
    purgeExpired(data);
    return { data, writable: true };
  } catch {
    return { data: emptyVault(), writable: false };
  }
}

export async function readVault(): Promise<VaultData> {
  return (await loadVault()).data;
}

async function writeVault(data: VaultData): Promise<void> {
  if (!nativeVault?.writeClinicVault) throw new Error('The local storage module is unavailable.');
  await nativeVault.writeClinicVault(encryptJson(await keyHex(), JSON.stringify(data)));
}

export async function discardUnreadableVault(): Promise<void> {
  keyTask = null;
  for (const name of [
    'clinic-vault-v1.bin',
    'clinic-vault-v1.bin.new',
    'clinic-vault-v1.bin.bak',
  ]) {
    const file = new File(Paths.document, name);
    if (file.exists) file.delete();
  }
  await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
}

export function updateVault(change: (data: VaultData) => void): Promise<VaultData> {
  const run = chain.then(async () => {
    const loaded = await loadVault();
    if (!loaded.writable) throw new Error('Vault cannot be opened.');
    const data = loaded.data;
    change(data);
    purgeExpired(data);
    await writeVault(data);
    return data;
  });
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function audit(data: VaultData, event: AuditEvent): void {
  data.audit.push(event);
  if (data.audit.length > 400) data.audit.splice(0, data.audit.length - 400);
}

export async function wipeClinicalData(uid: string): Promise<void> {
  await updateVault((data) => {
    const owned = new Set(
      data.patients.filter((patient) => patient.ownerUid === uid).map((patient) => patient.id),
    );
    data.patients = data.patients.filter((patient) => !owned.has(patient.id));
    data.sessions = data.sessions.filter(
      (session) =>
        session.ownerUid !== uid && (session.patientId === null || !owned.has(session.patientId)),
    );
    delete data.settingsByUid[uid];
    data.audit = data.audit.filter((event) => event.uid !== uid);
    audit(data, { at: new Date().toISOString(), uid, action: 'wipe', detail: 'account' });
  });
}

export async function deleteRecordingFile(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try {
    deleteTemporaryFile(path);
  } catch {
    // Startup cleanup retries leftover preview recordings.
  }
}
