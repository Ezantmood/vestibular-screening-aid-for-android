import { strict as assert } from 'node:assert';
import { copyFile } from 'node:fs/promises';
import { setup } from './clinicHarness.mjs';
import { cameraFixture, installDrawnLandmarks, setInput, stopped } from './cameraFixture.mjs';

// A misplaced marker can silently reverse a single-eye check on a small screen.
const t = await setup({
  layout: true,
  context: { serviceWorkers: 'block', reducedMotion: 'reduce' },
});
const { page, get, click, shot } = t;
const problems = [];
const sizes = [
  [390, 844, 100],
  [844, 390, 100],
  [320, 617, 200],
  [768, 1024, 100],
  [1440, 680, 100],
  [1280, 920, 100],
];
try {
  await installDrawnLandmarks(t);
  await cameraFixture(t);
  await copyFile('node_modules/axe-core/axe.min.js', t.root + '/axe.js');
  await page.addScriptTag({ url: '/axe.js' });
  await setInput(t, 'eye');
  if (process.argv.includes('--vi')) {
    await click('language');
    await page.locator('html[lang=vi]').waitFor();
  }
  if (process.argv.includes('--30fps'))
    await page.evaluate(() => {
      window.fixtureCamera.limitTo30 = true;
    });
  await click('individual');
  await click('test-horizontal-saccades');
  await shot('source-' + (process.argv.includes('--vi') ? 'vi' : 'en'));
  await page.evaluate(() => {
    const log = (window.fixtureCamera.events = []);
    new MutationObserver(() => {
      const alert = document.querySelector('[data-testid=camera-error]')?.textContent;
      const message = alert || document.querySelector('[data-testid=check-summary]')?.textContent;
      if (message && log.at(-1)?.message !== message)
        log.push({ ms: Math.round(performance.now()), message });
    }).observe(document.body, { childList: true, subtree: true });
  });
  for (const [width, height, font] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate((scale) => {
      document.documentElement.style.fontSize = scale + '%';
    }, font);
    await click('start');
    await get('hint')
      .filter({ hasText: /Tracking|Đang theo dõi/ })
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const video = document.querySelector('.camera-frame video').getBoundingClientRect();
      const centres = ['left', 'right'].map((s) => {
        const r = document.querySelector('.eye-mark.' + s).getBoundingClientRect();
        return [
          (r.x + r.width / 2 - video.x) / video.width,
          (r.y + r.height / 2 - video.y) / video.height,
        ];
      });
      return { centres, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    const offset = Math.max(
      ...layout.centres.map(([x, y], i) => Math.hypot(x - (i ? 378 : 262) / 640, y - 218 / 480)),
    );
    console.log(
      t.name,
      width,
      height,
      font,
      'max eye offset',
      offset.toFixed(4),
      'overflow',
      layout.overflow,
    );
    if (offset > 0.012 || layout.overflow > 1) problems.push({ width, height, layout });
    if (width === 390 || width === 320) {
      const access = await page.evaluate(async () =>
        (
          await window.axe.run(document, {
            runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
          })
        ).violations.map((v) => [
          v.id,
          v.nodes.map((n) => [n.target, n.failureSummary]).slice(0, 3),
        ]),
      );
      if (access.length) problems.push({ width, access });
    }
    await get('rate-label')
      .filter({ hasText: /Below target|not verified|Chưa đủ|Chưa xác minh/ })
      .waitFor();
    await shot('eyes-' + width);
    await get('eye-confirm').check();
    await click('calibrate');
    await get('alignment').waitFor();
    await page.waitForFunction(
      () => document.querySelector('.dot')?.style.visibility === 'visible',
    );
    const scope = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const board = rect('.stage-board');
      const header = Math.max(rect('.stage header strong').bottom, rect('.live-status').bottom);
      const controls = rect('.stage footer');
      const dot = rect('.dot');
      return {
        top: board.top - header,
        bottom: controls.top - board.bottom,
        scroll: document.querySelector('.stage').scrollWidth - innerWidth,
        controls: innerHeight - controls.bottom,
        dot: dot.width,
      };
    });
    if (
      scope.top < 0 ||
      scope.controls < 0 ||
      scope.scroll > 1 ||
      scope.bottom < 0 ||
      scope.dot !== 20
    )
      problems.push({ width, height, scope });
    await shot('hold-' + width);
    if (!(await get('cancel').isVisible()))
      throw Error('Alignment disappeared before the stop tap');
    await click('cancel');
    await get('start').waitFor();
    assert.ok(await stopped(t));
  }
  t.assertClean();
  assert.deepEqual(problems, []);
  console.log('Mirrored camera and pupil markers, large text, target and controls passed.', t.name);
} catch (e) {
  console.error('Layout interrupted', await page.evaluate(() => window.fixtureCamera?.events));
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
