import { strict as assert } from 'node:assert';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { listen, simulationFile, output } from './site.mjs';

// Exercises the production bundle with real display time and no camera access.
// Optional remote tests take the review code on stdin, never in a URL or argument.
const ids = [
  'smooth-pursuit',
  'horizontal-saccades',
  'vertical-saccades',
  'anti-saccade',
  'gaze-nystagmus',
  'okn',
];
const measures = [
  ['gain-left', '0.95'],
  ['lat-left', '183 ms'],
  ['acc-v', '0.97'],
  ['err', '0.11'],
  ['direction', 'up'],
  ['asym', '0.07'],
];
// A device descriptor changes emulation only. The log records the actual
// browser engine separately. mac-chrome starts installed Chrome on the host.
const profiles = new Map([
  ['mac-chrome', null],
  ['android', 'Pixel 7'],
  ['windows-chrome', 'Desktop Chrome'],
  ['windows-edge', 'Desktop Edge'],
  ['mac-webkit', 'Desktop Safari'],
  ['iphone', 'iPhone 15'],
  ['ipad', 'iPad Pro 11'],
]);
const target = process.env.REVIEW_PROFILE;
if (target && !profiles.has(target)) throw Error('Unknown review profile');
const descriptor = profiles.get(target);
const device = descriptor ? devices[descriptor] : undefined;
const engine = (device ? device.defaultBrowserType === 'webkit' : process.argv.includes('--webkit'))
  ? webkit
  : chromium;
const mobile = device?.isMobile ?? process.argv.includes('--mobile');
const external = process.env.REVIEW_URL;
const short = process.argv.includes('--short');
const folder = resolve(
  'artifacts/browser',
  (target ? 'profile-' + target : engine.name() + (mobile ? '-mobile' : '-desktop')) +
    (external ? '-remote' : '-local'),
);
await mkdir(folder, { recursive: true });
const browser = await engine.launch({
  timeout: 120000,
  ...(target === 'mac-chrome' ? { channel: 'chrome' } : {}),
});
const local = external ? null : await listen((req) => simulationFile(output, req.url));
const url = external ?? local.url;
let page;
const errors = [];
try {
  page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 920 },
    isMobile: mobile,
    hasTouch: mobile,
    ...device,
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(60000);
  const get = (id) => page.getByTestId(id);
  const click = async (id) => get(id).click();
  const image = (name) =>
    page.screenshot({ path: folder + '/' + name + '.png', fullPage: true, timeout: 60000 });
  page.on('pageerror', (err) => errors.push(err.name + ': ' + err.message.slice(0, 140)));
  page.on('request', (req) => {
    if (req.url().startsWith('http') && new URL(req.url()).origin !== new URL(url).origin)
      errors.push('Third-party request');
    if (req.method() === 'POST' && !['/access', '/logout'].includes(new URL(req.url()).pathname))
      errors.push('Unexpected write');
  });
  await page.addInitScript(() => {
    window.cameraCalls = 0;
    window.recordCalls = 0;
    for (const [api, operation] of [
      [IDBFactory.prototype, 'open'],
      [IDBFactory.prototype, 'deleteDatabase'],
      [Storage.prototype, 'getItem'],
      [Storage.prototype, 'setItem'],
    ]) {
      api[operation] = function () {
        window.recordCalls++;
        throw Error('Unexpected storage access by sample');
      };
    }
    if (navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async () => {
        window.cameraCalls++;
        throw Error('Camera requested by sample');
      };
    window.soundCalls = 0;
    HTMLMediaElement.prototype.play = async function () {
      window.soundCalls++;
    };
  });
  const started = Date.now();
  const opened = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.match(opened.headers()['permissions-policy'], /camera=\(\)/);
  if (external) {
    let supplied = '';
    for await (const chunk of process.stdin) supplied += chunk;
    const code = supplied.trim();
    assert.ok(code.length >= 10);
    await page.locator('input[name=code]').fill(code);
    const access = page.waitForResponse((r) => new URL(r.url()).pathname === '/access');
    await page.locator('form[action="/access"] button[type=submit]').click();
    assert.equal((await access).status(), 303, 'Review form must be accepted from this origin');
  }
  await get('battery').waitFor();
  console.log(
    JSON.stringify({
      engine: engine.name(),
      profile: descriptor ?? null,
      host: process.platform,
      version: browser.version(),
      emulatedMobile: mobile,
      entryMs: Date.now() - started,
    }),
  );
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('html').getAttribute('lang'), 'en-AU');
  await image('home');
  await click('profile');
  await page.getByRole('button', { name: /Minh Nguyễn/ }).click();
  async function save(name, count) {
    const download = page.waitForEvent('download', { timeout: 75000 });
    await click('pdf');
    const file = await download;
    const path = folder + '/' + name + '.pdf';
    await file.saveAs(path);
    const pdf = await PDFDocument.load(await readFile(path));
    assert.equal(pdf.getPageCount(), count);
    console.log(name, pdf.getPageCount(), 'pages');
  }
  async function run(id, scenario = 'complete') {
    await get('start').waitFor();
    assert.match(await get('sample-name').innerText(), /Minh Nguyễn/);
    assert(await page.locator('.mode').isVisible());
    assert(await get('signal-complete').isChecked());
    if (scenario !== 'complete') await get('signal-' + scenario).check();
    assert.equal(await get('board').count(), 0);
    const start = Date.now();
    await click('start');
    await get('board').waitFor();
    assert(await page.locator('.stage-mode').isVisible());
    assert(await get('cancel').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight));
    await get('result').waitFor({ timeout: 70000 });
    const timeMs = Date.now() - start;
    assert.ok(timeMs >= 12800);
    assert.equal(
      await get('result').getAttribute('data-quality'),
      scenario === 'lost'
        ? 'INVALID'
        : scenario === 'gap'
          ? 'POOR_DATA'
          : ids.indexOf(id) >= 0 && ids.indexOf(id) < 2
            ? 'GOOD_DATA'
            : 'RECORDED',
    );
    const i = ids.indexOf(id);
    if (i >= 0 && scenario === 'complete') {
      const [key, value] = measures[i];
      assert.equal(await page.locator('[data-metric="' + key + '"]').innerText(), value);
    }
    assert.match(await get('sample-name').innerText(), /Minh Nguyễn/);
    assert(await page.locator('.mode').isVisible());
    assert.equal(
      await get('next').count(),
      i < ids.length - 1 && id !== 'npc' && scenario === 'complete' ? 1 : 0,
    );
    if (scenario === 'gap') {
      const segments = await page
        .locator('.chart-plot path[vector-effect]')
        .evaluateAll((paths) =>
          paths.slice(-2).map((path) => path.getAttribute('d').split('M').length - 1),
        );
      assert.deepEqual(segments, [2, 2], 'Neither eye can bridge a missing interval');
    }
    if (scenario === 'lost') {
      assert.equal(await page.locator('[data-metric], .band').count(), 0);
      assert.equal(await page.locator('.chart').count(), 0);
    }
    assert.deepEqual(await page.evaluate(() => [window.cameraCalls, window.recordCalls]), [0, 0]);
    console.log(id, scenario, timeMs);
  }
  if (!short) {
    await click('battery');
    for (const [i, id] of ids.entries()) {
      await run(id);
      if (i < ids.length - 1) await click('next');
    }
    assert(await get('item-vertical-saccades').isHidden());
    await get('overview').press('Enter');
    await click('item-vertical-saccades');
    assert(await get('item-vertical-saccades').isHidden());
    await click('retry');
    await get('signal-lost').check();
    await click('start');
    await click('cancel');
    assert(await get('signal-lost').isChecked());
    await page.locator('.back').click();
    assert.equal(await page.locator('[data-metric=acc-v]').innerText(), '0.97');
    await click('retry');
    await run('vertical-saccades', 'gap');
    assert.equal(await page.locator('.report-rail button').count(), 6);
    assert.equal(await page.locator('.report-rail button:disabled').count(), 0);
    assert.equal(
      await page.locator('.report-rail button[aria-current=step]').getAttribute('data-testid'),
      'item-vertical-saccades',
    );
    await image('set');
    await save('set-en', 6);
    await click('language');
    await save('set-vi', 6);
    await page.locator('.back').click();
    await click('battery');
    await click('start');
    await click('cancel');
    await page.locator('.back').click();
    await page.locator('.recent').click();
    assert.match(await page.locator('h1').innerText(), /Saccade dọc/);
    assert.equal(await get('result').getAttribute('data-quality'), 'POOR_DATA');
    assert.equal(await page.evaluate(() => window.soundCalls), 0);
    await click('language');
    await page.locator('.back').click();
  }
  await click('test-npc');
  await run('npc');
  assert.equal(await get('pdf').count(), 0);
  await get('ruler').fill('42');
  await click('apply');
  await page.getByRole('alert').waitFor();
  await get('ruler').fill('6,5');
  await click('apply');
  assert.equal(await page.locator('[data-metric=npc]').innerText(), '6.5 cm');
  await save('npc-en', 1);
  await image('npc');
  await click('language');
  await save('npc-vi', 1);
  await get('ruler').fill('42');
  assert.equal(await page.locator('[data-metric=npc], .exports').count(), 0);
  await click('apply');
  assert.equal(await get('ruler').inputValue(), '42');
  assert.equal(await get('ruler').getAttribute('aria-invalid'), 'true');
  await get('ruler').fill('6,5');
  if (!short) {
    await click('retry');
    await run('npc', 'gap');
    assert.equal(await get('ruler').inputValue(), '');
    await get('ruler').fill('6,5');
    await click('apply');
    for (const field of ['break', 'recovery'])
      assert.equal(
        await page.locator('[data-metric=' + field + ']').innerText(),
        'Không đủ dữ liệu',
      );
    await save('npc-gap-vi', 1);
    await click('retry');
    await run('npc', 'lost');
    assert.equal(await get('ruler').count(), 0);
    await save('npc-lost-vi', 1);
  }
  await page.locator('.back').click();
  await click('individual');
  await click('test-smooth-pursuit');
  await run('smooth-pursuit', 'lost');
  await image('lost');
  await save('lost-vi', 1);
  await page.locator('.back').click();
  assert.equal(await get('individual').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('.complete').count(), 0);
  await click('profile');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Minh Nguyễn/ })
    .click();
  await page.locator('.recent').click();
  assert.equal(await get('result').getAttribute('data-quality'), 'INVALID');
  await page.locator('.back').click();
  await click('profile');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Sam Lee/ })
    .click();
  assert.equal(await page.locator('.recent, .complete').count(), 0);
  assert.equal(await get('individual').getAttribute('aria-expanded'), 'false');
  await click('battery');
  assert.match(await get('sample-name').innerText(), /Sam Lee/);
  assert(await get('signal-complete').isChecked());
  assert.deepEqual(await page.evaluate(() => [window.cameraCalls, window.recordCalls]), [0, 0]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('battery').waitFor();
  assert.equal(await page.locator('.recent').count(), 0);
  assert.equal(await page.evaluate(() => window.cameraCalls), 0);
  await click('exit');
  await page.locator('form[action="/logout"] button[type=submit]').click();
  if (external) {
    await page.locator('input[name=code]').waitFor();
    assert.equal(await page.evaluate(async () => (await fetch('/session')).status), 401);
    await page.goBack();
    await page.locator('input[name=code]').waitFor();
    assert.equal(await get('battery').count(), 0);
  } else await get('battery').waitFor();
  assert.deepEqual(errors, []);
  console.log('Evaluation workflow passed');
} catch (error) {
  if (page) {
    await page.screenshot({ path: folder + '/failure.png' }).catch(() => undefined);
    console.error(
      'UI state',
      await page
        .locator('body')
        .innerText({ timeout: 3000 })
        .then((t) => t.slice(-340))
        .catch(() => ''),
      errors,
    );
  }
  throw error;
} finally {
  await browser.close();
  local?.close();
}
