import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { PDFDocument } from 'pdf-lib';
import { setup, projectId } from './clinicHarness.mjs';

const app = await setup();
const { page, context, get, click, shot, fill, fixture } = app;
try {
  // A disposable database on a loopback test origin. The fixture entry is
  // created only here and is absent from the release and offline manifest.
  await build({
    entryPoints: ['web-clinic/storage.ts'],
    outfile: app.root + '/test-only.js',
    platform: 'browser',
    bundle: true,
    format: 'esm',
  });
  fixture.verified = true;
  let device = null;
  if (app.name === 'chromium') {
    device = await context.newCDPSession(page);
    await device.send('WebAuthn.enable');
    await device.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        ctap2Version: 'ctap2_1',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
        hasPrf: true,
      },
    });
  }
  await app.load();
  await app.login('a');
  await app.enter();
  await app.add('a');
  await page.evaluate(async (name) => {
    const { chartCommand } = await import(new URL('/test-only.js', location.href).href);
    const who = { uid: 'a', email: 'staff-a@example.invalid', emailVerified: true };
    const run = (change) => chartCommand(name, who, () => true, change);
    const { patients } = await run(null);
    const fixture = {
      patientId: patients[0].id,
      ownerUid: 'a',
      source: 'browser-camera',
      deviceModel: 'Isolated test fixture',
      durationMs: 10000,
      quality: 'RECORDED',
      testId: 'smooth-pursuit',
      mapping: 'relative',
      mode: 'both',
      normGroup: 'adult',
      evidence: {
        requested: 120,
        configured: 30,
        received: 29.97,
        mediaCadence: 29.98,
        elapsedMs: 9999,
        frames: 300,
        duplicates: 0,
        gaps: 299,
        longestGapMs: 34,
        path: 'video-presentation',
        result: 'below-target',
      },
      analysedFrames: 300,
      processingMs: 6,
      fps: 29.97,
      npcCm: null,
      clinicianNote: 'Fixture only.',
      trace: [
        {
          eyeSide: 'left',
          points: Array.from({ length: 300 }, (_, i) => ({
            x: 0.5 + 0.15 * Math.cos(i / 19),
            y: 0.5,
            tMs: (i * 1000) / 30,
          })),
        },
      ],
      signal: { observedMs: 9966, observedFrames: 300 },
    };
    for (let i = 0; i < 3; i++)
      await run({
        type: 'results',
        entries: [
          {
            ...fixture,
            id: 'fixture-' + i,
            mode: i === 0 ? 'left' : 'both',
            rows: [
              {
                id: 'relative-follow',
                value: ['0.1', '0.42', '0.53'][i],
                label: 'Eye and target correlation',
                flag: 'unscored',
                source: 'relative',
                unit: 'ratio',
              },
            ],
            createdAt: new Date(1700000000000 + i * 3600000).toISOString(),
          },
        ],
      });
  }, 'vsa-clinic-' + projectId);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('person');
  assert.equal(await get('history-item').count(), 3);
  await click('trends');
  await get('traces').waitFor();
  assert.equal(await get('traces').locator('circle').count(), 2);
  assert.equal(await page.locator('.record-summary dd').last().innerText(), '0.53');
  await shot('trends');
  await page.locator('.back').click();
  await get('history-item').first().click();
  assert.equal(await page.locator('[data-metric=relative-follow]').innerText(), '0.53');
  await fill('session-note', 'Lượt thử nội bộ. Check intervals.');
  await click('save-note');
  await get('export').waitFor();
  await shot('saved');
  await click('tab-settings');
  await fill('staff-name', 'Chuyên viên kiểm thử');
  await fill('workplace', 'PrivateChart');
  await get('logo').setInputFiles(app.output + '/trends.png');
  await page.locator('.clinic-logo').waitFor();
  await click('save-staff');
  await page.getByText('Chuyên viên kiểm thử', { exact: true }).waitFor();
  await click('tab-history');
  await get('history-item').first().click();
  assert.match(await get('session-note').inputValue(), /Lượt thử nội bộ/);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  for (const lang of ['en', 'vi']) {
    const download = page.waitForEvent('download', { timeout: 80000 });
    await click('export');
    const pdf = await download;
    const path = app.output + '/chart-' + lang + '.pdf';
    await pdf.saveAs(path);
    assert.equal((await PDFDocument.load(await readFile(path))).getPageCount(), 2);
    await page.locator('a.open-pdf').waitFor();
    await click('language');
    await page.locator(lang === 'en' ? 'html[lang=vi]' : 'html[lang=en-AU]').waitFor();
  }
  await context.setOffline(false);
  console.log(
    'Isolated history, newest-first, trend separation, notes, logo and offline bilingual PDF passed',
    app.name,
  );
  if (device) {
    await click('tab-settings');
    await click('passkey');
    await get('lock').waitFor();
    await click('lock');
    await get('unlock').waitFor();
    assert.equal(await get('staff-name').count(), 0);
    await click('unlock');
    await get('create').waitFor();
    await page.reload();
    await get('unlock').waitFor();
    await click('unlock');
    await get('create').waitFor();
    await click('tab-settings');
    await click('passkey');
    await get('lock').waitFor({ state: 'detached' });
    console.log('Unlock and relock on reload verified with a virtual authenticator');
  }
  app.assertClean();
} catch (e) {
  await app.debug();
  throw e;
} finally {
  await app.finish();
}
