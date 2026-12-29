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
    stdin: {
      contents: `${await readFile('web-clinic/storage.ts', 'utf8')}
        // Simulate upgrading a pre-gate local vault on this loopback origin.
        export async function previousVault(name,row){
          const db=await openDatabase(name);
          try{
            const {data,key,revision}=await read(db);
            data.sessions.push(row);
            await write(db,key,revision,data,()=>true);
          }finally{db.close()}
        }
        export {summarizeEyeSignal} from '../src/clinic/trace';
        export {syntheticRecord} from '../scripts/measurementFixture';
        export {clinicalPdf} from './print';
        export { retryCopy } from './capture/copy';
        export { analysisRateText, displayGapText, fpsText } from './strings';`,
      resolveDir: process.cwd() + '/web-clinic',
      loader: 'ts',
    },
    outfile: app.root + '/test-only.js',
    loader: { '.svg': 'text' },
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
  const labels = await page.evaluate(async () => {
    const { analysisRateText, displayGapText, fpsText } = await import(
      new URL('/test-only.js', location.href).href
    );
    return [
      analysisRateText(299, 10000),
      analysisRateText(300, 10001),
      analysisRateText(300, 10000),
      analysisRateText(300, null),
      displayGapText(100),
      displayGapText(100.001),
      displayGapText(101),
      fpsText(119.999),
      fpsText(120),
    ];
  });
  assert.deepEqual(labels, [
    '29.90',
    '<30',
    '30.00',
    '—',
    '100.00',
    '>100',
    '101.00',
    '<120',
    '120.00',
  ]);
  const messages = await page.evaluate(async () => {
    const { retryCopy } = await import(new URL('/test-only.js', location.href).href);
    const points = Array.from({ length: 41 }, (_, i) => ({ x: 0.5, y: 0.5, tMs: i * 44.99999 }));
    const capture = { invalidReason: 'fragmented' };
    const entry = { capture, trace: [{ eyeSide: 'left', points }] };
    return [
      retryCopy('en', entry),
      retryCopy('vi', entry),
      retryCopy('en', { capture, trace: [] }),
    ];
  });
  assert.match(messages[0], /one eye was 1799 ms/);
  assert.match(messages[1], /một mắt là 1799 ms/);
  assert.doesNotMatch(messages[2], /interval in one eye/);
  await app.login('a');
  await app.enter();
  await app.add('a');
  await page.evaluate(async (name) => {
    const { chartCommand, syntheticRecord, previousVault, clinicalPdf, summarizeEyeSignal } =
      await import(new URL('/test-only.js', location.href).href);
    const who = { uid: 'a', email: 'staff-a@example.invalid', emailVerified: true };
    const run = (change) => chartCommand(name, who, () => true, change);
    const { patients } = await run(null);
    const low = {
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
      capture: {
        width: 1280,
        height: 960,
        facing: 'user',
        medianLatencyMs: 21,
        p95LatencyMs: 31,
        sameImages: 0,
        displayFrames: 598,
        maxDisplayGapMs: 44.25,
        dropped: 0,
      },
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
    const old = {
      ...low,
      id: 'legacy',
      createdAt: new Date(1600000000000).toISOString(),
      rows: [
        {
          id: 'relative-follow',
          value: '9.87',
          label: 'Eye and target correlation',
          unit: 'ratio',
          source: 'relative',
          flag: 'unscored',
        },
      ],
    };
    const originalView = await run(null);
    const denied = await Promise.allSettled([
      run({ type: 'results', entries: [old] }),
      run({
        type: 'checkpoint',
        value: {
          id: 'old',
          patientId: old.patientId,
          plan: [old.testId],
          skipped: [],
          entries: [old],
        },
      }),
      clinicalPdf([old], originalView),
    ]);
    if (
      denied.some((r) => r.status !== 'rejected') ||
      denied[0].reason.reason !== 'invalid' ||
      denied[1].reason.reason !== 'invalid' ||
      denied[2].reason.message !== 'Mixed report'
    )
      throw Error('Low rate record escaped a gate');
    await previousVault(name, old);
    const candidate = syntheticRecord('smooth-pursuit');
    const fixture = {
      ...candidate,
      ownerUid: 'a',
      patientId: patients[0].id,
      deviceModel: 'Isolated test fixture',
      quality: 'POOR_DATA',
      mapping: 'relative',
      display: undefined,
    };
    for (let i = 0; i < 4; i++) {
      // Preserve missing samples as a break in both lines, including in the PDF.
      const trace = (i === 0 ? fixture.trace.slice(0, 1) : fixture.trace).map((eye) => ({
        ...eye,
        points: eye.points.map((p) =>
          i === 2 && p.tMs >= 4000 && p.tMs < 4400 ? { ...p, x: null, y: null } : p,
        ),
      }));
      await run({
        type: 'results',
        entries: [
          {
            ...fixture,
            id: 'fixture-' + i,
            trace,
            signal: summarizeEyeSignal(trace),
            mode: i === 0 ? 'left' : 'both',
            rows: [
              {
                id: 'relative-follow',
                value: ['0.1', '0.42', '0.53', '—'][i],
                label: 'Eye and target correlation',
                flag: 'unscored',
                source: 'relative',
                unit: 'ratio',
              },
            ],
            createdAt: new Date(1700000000000 + (i === 3 ? -1 : i) * 3600000).toISOString(),
          },
        ],
      });
    }
    const draft = {
      ...candidate,
      id: 'pending-record',
      patientId: patients[0].id,
      ownerUid: 'a',
      clinicianNote: 'Draft kept here.',
    };
    await run({
      type: 'checkpoint',
      value: {
        id: 'pending-session',
        patientId: draft.patientId,
        plan: [draft.testId],
        entries: [draft],
        skipped: [],
      },
    });
    // Test the full allowed identifier length on a separately rendered chart.
    const widest = await run(null);
    widest.patients[0].externalId = 'W'.repeat(40);
    widest.patients[0].name = 'V'.repeat(80);
    const wide = await clinicalPdf([draft], widest);
    if (!wide.size) throw Error('Blank long-ID chart');
  }, 'vsa-clinic-' + projectId);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('drafts');
  const draft = await get('resume-draft').innerText();
  for (const text of ['PersonAlpha', 'LocalCase707-a', 'Smooth Pursuit', 'Saved', 'Expires'])
    assert(draft.toLowerCase().includes(text.toLowerCase()), draft);
  await click('resume-draft');
  assert.equal(await get('trial-note').inputValue(), 'Draft kept here.');
  assert.equal(await page.locator('.chart, [data-metric], .diagnostics').count(), 0);
  await get('result-details').focus();
  await page.keyboard.press('Enter');
  await page.locator('dialog .chart').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  assert.ok(await get('result-details').evaluate((el) => el === document.activeElement));
  assert.equal(await get('trial-note').inputValue(), 'Draft kept here.');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await click('drafts');
  await page.evaluate(() => {
    const before = Date.now;
    Date.now = () => before() + 24 * 3600000;
    document.querySelector('[data-testid=resume-draft]').click();
    Date.now = before;
  });
  await get('resume-draft').waitFor({ state: 'detached' });
  assert.equal(await get('trial-note').count(), 0);
  await page.keyboard.press('Escape');
  await click('person');
  assert.equal(await get('history-item').count(), 5);
  await get('history-item').nth(3).click();
  assert.match(await get('lab-result').innerText(), /No response met the calculation criteria/);
  assert.equal(await get('result-facts').count(), 0);
  await click('result-details');
  assert.equal(await page.locator('[data-metric=relative-follow]').innerText(), 'Not enough data');
  assert.doesNotMatch(await get('result-facts').innerText(), /Units/);
  await page.keyboard.press('Escape');
  await page.locator('.back').click();
  await get('history-item').last().click();
  await get('legacy-result').waitFor();
  await get('export-blocked').waitFor();
  assert.equal(await get('export').count(), 0);
  assert.equal(await page.locator('[data-metric]').count(), 0);
  assert.equal(await get('session-note').inputValue(), 'Fixture only.');
  assert.doesNotMatch(await get('legacy-result').innerText(), /9\.87/);
  await page.locator('.back').click();
  await click('trends');
  await get('traces').waitFor();
  assert.equal(await get('traces').locator('circle').count(), 2);
  assert.match(await page.locator('.trend-label').innerText(), /ratio.*Both eyes/);
  await click('trend-series');
  assert.equal(await get('series-option').count(), 2);
  await get('series-option').filter({ hasText: 'Left eye' }).click();
  assert.equal(await get('traces').count(), 0);
  assert.match(await page.locator('.trend-label').innerText(), /Left eye/);
  await click('trend-series');
  await get('series-option').filter({ hasText: 'Both eyes' }).click();
  await get('traces').waitFor();
  assert.equal(await page.locator('.record-summary dd').last().innerText(), '0.53');
  await shot('trends');
  await page.locator('.back').click();
  await get('history-item').nth(2).click();
  await click('result-details');
  assert.match(await get('result-facts').innerText(), /Left eye/);
  assert.equal(await page.locator('.legend .right').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('.back').click();
  await get('history-item').first().click();
  assert.equal(await page.locator('.chart, [data-metric], .diagnostics').count(), 0);
  await click('result-details');
  const facts = await get('result-facts').innerText();
  assert.match(facts, /Both eyes/);
  assert.match(facts, /Units.*ratio/);
  assert.equal(await page.locator('.chart-plot path[fill=none]').count(), 2);
  const visibleBreaks = await page
    .locator('.chart-plot path[fill=none]')
    .evaluateAll((paths) => paths.map((p) => p.getAttribute('d').split('M').length - 1));
  assert.deepEqual(visibleBreaks, [2, 2]);
  assert(
    await page
      .locator('.chart')
      .evaluate((el) =>
        ['.result-facts', '.interpret'].every(
          (s) =>
            document.querySelector(s).getBoundingClientRect().bottom <=
            el.getBoundingClientRect().top,
        ),
      ),
  );
  assert.equal(await page.locator('[data-metric=relative-follow]').innerText(), '0.53');
  await shot('report-details');
  assert.match(await page.locator('.diagnostics').innerText(), /600 \| 16\.67 ms/);
  await page.keyboard.press('Escape');
  await fill('session-note', 'Lượt thử nội bộ. Check intervals.');
  await click('save-note');
  await get('export').waitFor();
  await shot('saved');
  await click('tab-settings');
  await click('settings-profile');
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
    await click('settings-privacy');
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
    await click('settings-privacy');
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
