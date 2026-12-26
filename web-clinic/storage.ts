import {
  ClinicProblem,
  applyChange,
  decodeChart,
  emptyChart,
  requireIdentity,
  viewFor,
  type Identity,
  type Chart,
  type Change,
  type ChartView,
} from './records';

const store = 'sealed';
type Sealed = { schema: 1; revision: number; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
const encoder = new TextEncoder();
const aad = (revision: number) => encoder.encode('vsa-browser-chart-v1/' + revision);

function openDatabase(name: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(name, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(store);
    opening.onblocked = () => reject(new ClinicProblem('locked'));
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => resolve(opening.result);
  });
}

async function read(db: IDBDatabase) {
  const [secret, sealed] = await new Promise<[CryptoKey | undefined, Sealed | undefined]>(
    (resolve, reject) => {
      const transaction = db.transaction(store, 'readonly');
      const source = transaction.objectStore(store);
      const first = source.get('key');
      const second = source.get('chart');
      transaction.oncomplete = () => resolve([first.result, second.result]);
      transaction.onabort = () => reject(transaction.error);
    },
  );
  if (secret === undefined && sealed === undefined) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    return { key, revision: 0, data: emptyChart() };
  }
  if (
    !secret ||
    !sealed ||
    sealed.schema !== 1 ||
    !Number.isSafeInteger(sealed.revision) ||
    sealed.revision <= 0 ||
    secret.extractable
  )
    throw new ClinicProblem('locked');
  const clear = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.iv, additionalData: aad(sealed.revision) },
    secret,
    sealed.data,
  );
  const data = decodeChart(new TextDecoder('utf-8', { fatal: true }).decode(clear));
  return { data, key: secret, revision: sealed.revision };
}

async function write(
  db: IDBDatabase,
  key: CryptoKey,
  revision: number,
  data: Chart,
  stillActive: () => boolean,
) {
  const plain = JSON.stringify(data);
  decodeChart(plain);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(revision + 1) },
    key,
    encoder.encode(plain),
  );
  const value: Sealed = { schema: 1, revision: revision + 1, iv, data: cipher };
  return new Promise<void>((resolve, reject) => {
    const tr = db.transaction(store, 'readwrite');
    const dest = tr.objectStore(store);
    const existingKey = dest.getKey('key');
    const current = dest.get('chart');
    let failed: ClinicProblem | undefined;
    current.onsuccess = () => {
      const fromDisk: Sealed | undefined = current.result;
      if (!stillActive()) failed = new ClinicProblem('account');
      else if (revision > 0 && existingKey.result === undefined)
        failed = new ClinicProblem('locked');
      else if ((fromDisk?.revision ?? 0) !== revision) failed = new ClinicProblem('stale');
      if (failed) {
        tr.abort();
        return;
      }
      if (!revision) dest.add(key, 'key');
      dest.put(value, 'chart');
    };
    tr.oncomplete = () => resolve();
    tr.onabort = () => reject(failed ?? tr.error);
  });
}

// A single atomic IndexedDB transaction commits the key and first ciphertext.
// Encryption is finished before that transaction. Compare revisions in the
// transaction to prevent an old tab from overwriting a newer chart.
export async function chartCommand(
  name: string,
  who: Identity,
  stillActive: () => boolean,
  change: Change | null,
  expected?: number,
): Promise<ChartView> {
  requireIdentity(who);
  if (!stillActive()) throw new ClinicProblem('account');
  let db: IDBDatabase | undefined;
  let writing = false;
  try {
    db = await openDatabase(name);
    const { data, key, revision } = await read(db);
    if (!stillActive()) throw new ClinicProblem('account');
    if (expected !== undefined && revision !== expected) throw new ClinicProblem('stale');
    if (change) {
      const before = change.type === 'open' && !change.login ? JSON.stringify(data) : null;
      applyChange(data, who, change);
      if (before !== null && before === JSON.stringify(data)) return viewFor(data, who, revision);
      writing = true;
      await write(db, key, revision, data, stillActive);
    }
    return viewFor(data, who, revision + (change ? 1 : 0));
  } catch (error) {
    if (error instanceof ClinicProblem) throw error;
    throw new ClinicProblem(
      writing || (error instanceof DOMException && error.name === 'QuotaExceededError')
        ? 'storage'
        : 'locked',
    );
  } finally {
    db?.close();
  }
}
