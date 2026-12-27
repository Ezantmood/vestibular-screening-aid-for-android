import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';
import { serveClinic } from './clinicSite.mjs';

for (const engine of [chromium, webkit]) {
  const root = resolve('artifacts/test-vault/' + engine.name());
  await mkdir(root, { recursive: true });
  await writeFile(
    root + '/index.html',
    '<!doctype html><html><body>Local storage tests</body></html>',
  );
  await build({
    entryPoints: {
      storage: 'web-clinic/storage.ts',
      records: 'web-clinic/records.ts',
      fixture: 'scripts/measurementFixture.ts',
    },
    outdir: root,
    bundle: true,
    format: 'esm',
    splitting: true,
    platform: 'browser',
  });
  const host = await serveClinic(root),
    browser = await engine.launch({ timeout: 90000 });
  const db = 'local-isolated-storage-check';
  try {
    const page = await browser.newPage();
    await page.goto(host.url);
    const ready = await page.evaluate(async (name) => {
      const { chartCommand } = await import(new URL('/storage.js', location.href).href);
      const { applyChange, emptyChart } = await import(new URL('/records.js', location.href).href);
      const actor = { uid: 'a', emailVerified: true, email: 'a@example.invalid' };
      const other = { uid: 'b', emailVerified: true, email: 'b@example.invalid' };
      const open = { type: 'open', login: true, lang: 'en' };
      const fields = {
        name: 'PrivateChart',
        sex: 'unspecified',
        birthDate: '2001-12-31',
        notes: 'NoteOnlyOnDevice',
        externalId: 'Case0',
      };
      const record = { type: 'patient', create: true, id: 'alpha', fields };
      const run = (who, op, rev) => chartCommand(name, who, () => true, op, rev);
      const expected = async (code, op) => {
        try {
          await op();
        } catch (e) {
          if (e.reason === code) return;
          throw Error('Expected ' + code + ' instead of ' + e.reason);
        }
        throw Error('Expected rejection ' + code);
      };
      await expected('account', () => run({ ...actor, emailVerified: false }, open));
      const a = await run(actor, open);
      if (a.profile.role !== 'admin') throw Error('First local profile');
      await expected('last-admin', () => run(actor, { type: 'role', uid: 'a', role: 'clinician' }));
      const start = await run(actor, record);
      await expected('duplicate', () => run(actor, { ...record, id: 'new' }));
      const b = await run(other, open);
      if (
        b.profile.role !== 'clinician' ||
        b.staff.length !== 1 ||
        b.patients.length ||
        b.activity.some((e) => e.uid !== 'b')
      )
        throw Error('Cross-account chart');
      await expected('permission', () => run(other, { ...record, create: false }));
      await expected('permission', () => run(other, { type: 'delete', id: 'alpha' }));
      await expected('permission', () => run(other, { type: 'role', uid: 'b', role: 'admin' }));
      await expected('stale', () => run(actor, { type: 'purge' }, start.revision));
      await expected('account', () => chartCommand(name, actor, () => false, open));
      const changed = await run(other, {
        ...record,
        id: 'beta',
        fields: { ...fields, name: 'PrivateChart B' },
      });
      const attempts = await Promise.allSettled(
        ['Renamed one', 'Renamed two'].map((value) =>
          run(
            actor,
            { ...record, fields: { ...fields, name: value }, create: false },
            changed.revision,
          ),
        ),
      );
      if (
        attempts.filter((r) => r.status === 'fulfilled').length !== 1 ||
        attempts.find((r) => r.status === 'rejected')?.reason.reason !== 'stale'
      )
        throw Error('Concurrent edits');
      const before = await run(actor, null);
      const write = IDBObjectStore.prototype.put;
      try {
        IDBObjectStore.prototype.put = function () {
          throw new DOMException('Test quota', 'QuotaExceededError');
        };
        await expected('storage', () => run(actor, { type: 'delete', id: 'alpha' }));
      } finally {
        IDBObjectStore.prototype.put = write;
      }
      const after = await run(actor, null);
      if (JSON.stringify(before) !== JSON.stringify(after))
        throw Error('Lost data after failed write');
      await expected('invalid', () =>
        run(actor, {
          type: 'results',
          entries: [{ source: 'simulation', patientId: 'alpha', ownerUid: 'a' }],
        }),
      );
      const { syntheticRecord } = await import(new URL('/fixture.js', location.href).href);
      const partial = {
        id: 'draft-b',
        patientId: 'beta',
        plan: ['smooth-pursuit'],
        skipped: [],
        entries: [
          {
            ...syntheticRecord('smooth-pursuit'),
            id: 'first',
            ownerUid: 'b',
            patientId: 'beta',
          },
        ],
      };
      const checkpoint = { type: 'checkpoint', value: partial };
      const draft = await run(other, checkpoint);
      if (draft.drafts.length !== 1 || (await run(actor, null)).drafts.length)
        throw Error('Draft isolation');
      await expected('permission', () => run(actor, { type: 'discard', id: partial.id }));
      await expected('invalid', () =>
        run(other, {
          type: 'checkpoint',
          value: { ...partial, entries: [{ ...partial.entries[0], clip: {} }] },
        }),
      );
      for (const unexpected of [
        { proof: undefined },
        { proof: { ...partial.entries[0].proof, deviceId: 'forbidden' } },
        { proof: { ...partial.entries[0].proof, sensorHz: 119.999 } },
        { evidence: { ...partial.entries[0].evidence, received: 29.97 } },
        { evidence: { requested: 120, video: {} } },
        { trace: [{ eyeSide: 'left', points: [{ x: 0, y: 0, tMs: 0, mesh: [] }] }] },
        { display: [{ x: 0, y: 0, tMs: 0, cameraId: 'not permitted' }] },
        { capture: { image: [] } },
        { calibration: { frames: [{}] } },
        { signal: { eyeContour: [] } },
        { quality: 'RECORDED', rows: [{ flag: 'unscored', label: { frame: 0 } }] },
        { quality: 'RECORDED', rows: [{ flag: 'red' }] },
      ]) {
        const bad = { ...partial.entries[0], ...unexpected };
        await expected('invalid', () =>
          run(other, { type: 'checkpoint', value: { ...partial, entries: [bad] } }),
        );
        await expected('invalid', () => run(other, { type: 'results', entries: [bad] }));
      }
      await expected('invalid', () =>
        run(other, { type: 'checkpoint', value: { ...partial, clip: {} } }),
      );
      await run(other, { type: 'discard', id: partial.id });
      let data = emptyChart();
      const day = 86400000,
        now = Date.now();
      applyChange(data, actor, open, now);
      applyChange(data, actor, record, now);
      applyChange(data, actor, { type: 'delete', id: 'alpha' }, now);
      data.sessions.push({ patientId: 'alpha' });
      applyChange(data, actor, { type: 'purge' }, now + 30 * day - 1);
      if (data.patients.length !== 1) throw Error('Early purge');
      applyChange(data, actor, { type: 'purge' }, now + 30 * day);
      if (data.patients.length || data.sessions.length) throw Error('Purge incomplete');
      const drafts = emptyChart();
      applyChange(drafts, other, open, now);
      applyChange(drafts, other, { ...record, id: 'beta' }, now);
      applyChange(drafts, other, checkpoint, now);
      applyChange(drafts, other, { type: 'purge' }, now + day - 1);
      if (drafts.drafts.length !== 1) throw Error('Draft expired early');
      applyChange(drafts, other, { type: 'purge' }, now + day);
      if (drafts.drafts.length) throw Error('Draft not purged');
      applyChange(drafts, other, checkpoint, now + day);
      applyChange(drafts, other, { type: 'logout', wipe: true }, now + day);
      if (drafts.drafts.length) throw Error('Draft not wiped');
      return (await run(actor, null)).revision;
    }, db);
    assert(ready > 0);
    await page.reload();
    const check = await page.evaluate(
      async ({ name, rev }) => {
        const { chartCommand } = await import(new URL('/storage.js', location.href).href);
        const who = { uid: 'a', emailVerified: true, email: 'a@example.invalid' };
        const read = () => chartCommand(name, who, () => true, null);
        const result = await read();
        if (result.patients.length !== 2 || result.revision !== rev) throw Error('Reload failed');
        const access = async (kind, arg) => {
          const db = await new Promise((ok, fail) => {
            const handle = indexedDB.open(name);
            handle.onsuccess = () => ok(handle.result);
            handle.onerror = () => fail(handle.error);
          });
          try {
            return await new Promise((ok, fail) => {
              const txn = db.transaction('sealed', kind === 'read' ? 'readonly' : 'readwrite'),
                store = txn.objectStore('sealed');
              const key = store.get('key'),
                row = store.get('chart');
              if (kind === 'remove') store.delete('key');
              if (kind === 'change') store.put(arg, 'chart');
              txn.oncomplete = () => ok({ key: key.result, row: row.result });
              txn.onabort = () => fail(txn.error);
            });
          } finally {
            db.close();
          }
        };
        const { key, row } = await access('read');
        if (key.extractable || key.algorithm.length !== 256 || key.algorithm.name !== 'AES-GCM')
          throw Error('Wrong key');
        if (new TextDecoder().decode(row.data).includes('NoteOnlyOnDevice'))
          throw Error('Plaintext');
        const blocked = async () => {
          try {
            await chartCommand(name, who, () => true, { type: 'purge' });
          } catch (e) {
            if (e.reason === 'locked') return;
            throw e;
          }
          throw Error('Expected locked store');
        };
        const altered = row.data.slice(0);
        new Uint8Array(altered)[0] ^= 1;
        await access('change', { ...row, data: altered });
        await blocked();
        await access('change', row);
        if ((await read()).patients.length !== 2) throw Error('Restored snapshot missing');
        await access('remove');
        await blocked();
        const kept = await access('read');
        return (
          kept.key === undefined &&
          kept.row.revision === rev &&
          kept.row.data.byteLength === row.data.byteLength
        );
      },
      { name: db, rev: ready },
    );
    assert(check);
    console.log(
      'Vault checks passed',
      engine.name(),
      'owner scope, competing tabs, expiry, quota, encryption, corruption, missing key.',
    );
  } finally {
    host.close();
    await browser.close();
  }
}
