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
  [568, 320, 200],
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
  await click('test-horizontal-saccades');
  assert.equal(await page.locator('video, details').count(), 0);
  assert.match(await get('camera-instructions').innerText(), /10 (seconds|giây)/);
  assert.equal(await page.evaluate(() => window.fixtureCamera.requests.length), 0);
  assert.equal(await get('visit-patient').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Anonymous|Ẩn danh|[a-f0-9]{8}/i);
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
      .filter({
        hasText:
          /below target|not verified|chưa đủ nhanh|Chưa xác minh|Limited tracking|còn hạn chế/,
      })
      .waitFor();
    assert.equal(await get('capture-patient').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /Anonymous|Ẩn danh|[a-f0-9]{8}/i);
    assert.match(await get('camera-source').innerText(), /Both eyes|Hai mắt/);
    assert.equal(await page.locator('details, .camera-timing').count(), 0);
    assert.doesNotMatch(await page.locator('main').innerText(), /FPS|[·•●]/);
    await shot('eyes-' + width);
    if (width === 390) {
      await click('alignment-options');
      await get('mirrored-source').check();
      await get('mirrored-source').uncheck();
      await page.keyboard.press('Escape');
      await get('alignment-options').waitFor();
      assert.ok(await get('alignment-options').evaluate((el) => el === document.activeElement));
      await click('preview-timing');
      assert.match(await page.locator('.camera-timing').innerText(), /120 FPS/);
      await click('run-probe');
      await get('probe-progress').waitFor();
      await click('back-to-alignment');
      await get('eye-confirm').waitFor();
      assert.ok(!(await get('eye-confirm').isChecked()));
      await click('preview-timing');
      assert.equal(await get('probe-progress').count(), 0);
      assert.equal(await get('probe-result').count(), 0);
      await page.keyboard.press('Escape');
      await get('hint')
        .filter({ hasText: /Tracking|Đang theo dõi/ })
        .waitFor();
      assert.ok(await get('preview-timing').evaluate((el) => el === document.activeElement));
    }
    await get('eye-confirm').check();
    await click('calibrate');
    await get('alignment').waitFor();
    await page.waitForFunction(
      () => document.querySelector('.dot')?.style.visibility === 'visible',
    );
    const scope = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const board = rect('.stage-board');
      const header = Math.max(
        rect('.stage header strong').bottom,
        rect('.live-status').bottom,
        rect('.stage-context').bottom,
      );
      const controls = rect('.stage footer');
      const hint = document.querySelector('.live-status');
      const original = hint.textContent;
      const bounds = rect('.stage-context');
      // Exercise each translation within one task, before another camera frame.
      // The user must not lose the target or Stop when tracking changes.
      const cueShifted = [...document.querySelectorAll('.cue-size')].some((node) => {
        hint.textContent = node.textContent;
        const range = document.createRange();
        range.selectNodeContents(hint);
        const text = range.getBoundingClientRect();
        return (
          text.top < 0 ||
          text.bottom > bounds.top ||
          text.right > innerWidth + 1 ||
          rect('.stage-board').top !== board.top ||
          rect('.stage footer').bottom > innerHeight
        );
      });
      hint.textContent = original;
      const dot = rect('.dot');
      return {
        cueShifted,
        top: board.top - header,
        bottom: controls.top - board.bottom,
        scroll: document.querySelector('.stage').scrollWidth - innerWidth,
        controls: innerHeight - controls.bottom,
        dot: dot.width,
      };
    });
    if (
      scope.cueShifted ||
      scope.top < 0 ||
      scope.controls < 0 ||
      scope.scroll > 1 ||
      scope.bottom < 0 ||
      scope.dot !== 20
    )
      problems.push({ width, height, scope });
    assert.match(await get('stage-context').innerText(), /Both eyes|Hai mắt/);
    await shot('hold-' + width);
    if (!(await get('cancel').isVisible()))
      throw Error('Alignment disappeared before the stop tap');
    await click('cancel');
    await get('start').waitFor();
    assert.ok(await stopped(t));
  }
  // A second run with two same-name records and a track that reports
  // the wrong lens. No permission request is allowed until explicit consent.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.back').click();
  await click('tab-records');
  for (const code of ['MA-014', 'MA-026']) {
    await click('create');
    await t.fill('person-name', 'Minh Anh');
    await t.fill('birth', code === 'MA-014' ? '2000-06-11' : '1997-02-03');
    await t.fill('external-id', code);
    await click('save-person');
    await get('person-tests').waitFor();
    await click('tab-records');
  }
  await t.fill('search', 'MA-026');
  await click('person');
  await click('person-tests');
  const calls = () => page.evaluate(() => window.fixtureCamera.requests.length);
  const before = await calls();
  await click('test-horizontal-saccades');
  assert.equal(before, await calls());
  assert.match(await get('visit-patient').innerText(), /MA-026/);
  await page.evaluate(() => {
    const fake = navigator.mediaDevices.getUserMedia;
    window.fixtureCamera.lens = 'environment';
    navigator.mediaDevices.getUserMedia = async (opts) => {
      const stream = await fake(opts);
      const track = stream.getVideoTracks()[0];
      const original = track.getSettings.bind(track);
      Object.defineProperty(track, 'getSettings', {
        value: () => ({ ...original(), facingMode: window.fixtureCamera.lens }),
      });
      return stream;
    };
  });
  await click('start');
  await get('camera-source')
    .filter({ hasText: /Rear camera|Camera sau/ })
    .waitFor();
  assert.match(await get('capture-patient').innerText(), /MA-026/);
  assert.match(await get('rate-label').innerText(), /correct source|chọn lại nguồn/);
  assert(await get('calibrate').isDisabled());
  await click('close-camera');
  await get('start').waitFor();
  assert(await stopped(t));
  await get('facing-environment').check();
  await click('start');
  await get('hint')
    .filter({ hasText: /Tracking|Đang theo dõi/ })
    .waitFor();
  await get('eye-confirm').check();
  for (const [eye, label] of [
    ['left', /Left eye|Mắt trái/],
    ['right', /Right eye|Mắt phải/],
  ]) {
    await get('eye-mode').selectOption(eye);
    await get('camera-source').filter({ hasText: label }).waitFor();
    assert(!(await get('eye-confirm').isChecked()));
    assert(!(await get('one-only').isChecked()));
    await get('eye-confirm').check();
    await get('one-only').check();
    assert.match(await get('capture-patient').innerText(), /MA-026/);
  }
  await get('rate-label')
    .filter({
      hasText: /below target|not verified|chưa đủ nhanh|Chưa xác minh|Limited tracking|còn hạn chế/,
    })
    .waitFor();
  await shot('eyes-named');
  await click('calibrate');
  await get('alignment').waitFor();
  const context = await get('stage-context').innerText();
  assert.match(context, /MA-026.*Minh Anh/);
  assert.match(context, /Right eye|Mắt phải/);
  assert.match(context, /Rear camera|Camera sau/);
  await shot('align-named');
  await page.evaluate(() => {
    window.fixtureCamera.lens = 'user';
  });
  await get('camera-error').waitFor();
  assert(await stopped(t));
  assert.match(await get('visit-patient').innerText(), /MA-026/);
  await page.locator('.back').click();
  await page.locator('.back').click();
  assert.match(await page.locator('.record-profile .task-heading').innerText(), /MA-026/);
  assert.equal(await get('history-item').count(), 0);
  await page.locator('.back').click();
  assert.equal(await get('search').inputValue(), 'MA-026');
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
