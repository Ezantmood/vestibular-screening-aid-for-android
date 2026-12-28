import { strict as assert } from 'node:assert';
import { copyFile, readdir } from 'node:fs/promises';
import { setup } from './clinicHarness.mjs';
import { buildSite, listen, staticFile } from './site.mjs';

const t = await setup({ context: { serviceWorkers: 'block', reducedMotion: 'reduce' } });
const { page, get, click, fill } = t;
const sizes = [
  [1280, 850],
  [768, 1024],
  [390, 844],
  [844, 390],
  [320, 640],
  [320, 640, 200],
];
const problems = [];
let simulation;

// Check the HTML fallback before JS hydrates, including the reduced-motion path.
async function checkLoading(p, url) {
  let resume;
  const ready = new Promise((resolve) => {
    resume = resolve;
  });
  await p.route(
    '**/app.js',
    async (request) => {
      await ready;
      await request.continue();
    },
    { times: 1 },
  );
  try {
    await p.goto(url, { waitUntil: 'commit' });
    const loading = p.locator('.loading[role=status]');
    await loading.waitFor();
    assert.equal(
      await loading.evaluate((el) => getComputedStyle(el, '::before').animationName),
      'none',
    );
  } finally {
    resume();
  }
}

async function checkLayout(p, screen, langs = ['vi', 'en']) {
  for (const lang of langs) {
    if (!(await p.locator('html[lang^=' + lang + ']').count())) {
      await p.getByTestId(screen.startsWith('login') ? 'auth-lang' : 'language').click();
      await p.locator('html[lang^=' + lang + ']').waitFor();
    }
    for (const [width, height, scale = 100] of sizes) {
      await p.setViewportSize({ width, height });
      const issue = await p.evaluate(async (scale) => {
        document.documentElement.style.fontSize = scale + '%';
        await document.fonts.ready;
        const nodes = document.querySelectorAll(
          'body, .account-shell, .task-page, .record-list, button, .record-detail, .menu-note, .lab-meta, nav',
        );
        return Array.from(nodes)
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.className || el.tagName, el.clientWidth, el.scrollWidth]);
      }, scale);
      const key = [screen, lang, width, scale].join('-');
      if (issue.length) problems.push([key, issue]);
      if (issue.length || (lang === 'vi' && [390, 1280].includes(width))) {
        await p.screenshot({ path: t.output + '/ui-' + key + '.png', fullPage: true });
      }
      if (width === 390) {
        const violations = await p.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
            })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        );
        if (violations.length) problems.push([key, violations]);
      }
    }
  }
  await p.setViewportSize({ width: 1280, height: 850 });
  await p.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  console.log(screen, langs.join('/'), 'checked', problems.length, 'issues so far');
}

async function menuChecks(p, mode) {
  const toggle = p.getByTestId('individual');
  const tiles = p.locator('.individual-tests .test-tile');
  const npc = p.getByTestId('test-npc');
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await tiles.count(), 6);
  assert(await tiles.first().isHidden());
  assert(await npc.isVisible());
  assert.equal(
    await toggle.getAttribute('aria-controls'),
    await p.locator('.individual-tests').getAttribute('id'),
  );
  await checkLayout(p, mode);
  if (t.name === 'webkit') {
    await p.setViewportSize({ width: 390, height: 844 });
    await toggle.tap();
    assert(await tiles.first().isVisible());
    await toggle.tap();
    assert(await tiles.first().isHidden());
  }
  // This WebKit build on macOS uses Option+Tab to include buttons in focus traversal.
  const nextControl = t.name === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
  await toggle.press(nextControl);
  assert(await npc.evaluate((el) => el === document.activeElement));
  await toggle.press('Space');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await toggle.press(nextControl);
  assert(await tiles.first().evaluate((el) => el === document.activeElement));
  await checkLayout(p, mode + '-open');
  const ids = await tiles.evaluateAll((items) => items.map((e) => e.dataset.testid));
  assert.deepEqual(ids, [
    'test-smooth-pursuit',
    'test-horizontal-saccades',
    'test-vertical-saccades',
    'test-anti-saccade',
    'test-gaze-nystagmus',
    'test-okn',
  ]);
  for (const id of [...ids, 'test-npc', 'battery']) {
    await p.getByTestId(id).press('Enter');
    await p.getByTestId('start').waitFor();
    await p.locator('.back').click();
    await p.waitForFunction((id) => document.activeElement?.dataset.testid === id, id);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  }
  assert.equal(await p.evaluate(() => window.captureCalls), 0);
}

try {
  page.setDefaultTimeout(10000);
  await t.context.addInitScript(() => {
    window.captureCalls = 0;
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia() {
          window.captureCalls++;
          throw Error('Unexpected camera request');
        },
      },
    });
  });
  await copyFile('node_modules/axe-core/axe.min.js', t.root + '/axe.js');
  await checkLoading(page, t.server.url);
  await get('email').waitFor();
  await page.addScriptTag({ url: '/axe.js' });
  await page.locator('.account-photo').evaluate((img) => img.decode());
  await checkLayout(page, 'login');
  await page.route('**/eye.jpg', (route) => route.abort());
  await page.reload();
  await get('email').waitFor();
  await page.locator('.account-photo').waitFor({ state: 'detached' });
  await page.addScriptTag({ url: '/axe.js' });
  await fill('email', 'invalid@example.invalid');
  await fill('password', 'invalid');
  await click('authenticate');
  await page.getByRole('alert').waitFor();
  await checkLayout(page, 'login-error', ['vi']);
  t.fixture.verified = true;
  await t.login('a');
  await t.enter();
  await checkLayout(page, 'empty');
  await click('trash');
  assert(await page.locator('.empty').isVisible());
  await click('trash');

  for (const [name, birth, id] of [
    ['Minh Anh', '1997-02-03', 'MA-026'],
    ['Minh Anh', '2000-06-11', 'MA-014'],
    ['Nguyễn Thị ' + 'A'.repeat(65), '1994-01-31', 'Z'.repeat(40)],
    ['An Bình', '1992-04-09', ''],
  ]) {
    await click('create');
    if (id === 'MA-026') {
      await click('save-person');
      assert.equal(await get('person-name').getAttribute('aria-invalid'), 'true');
      assert(await get('person-name').evaluate((el) => el === document.activeElement));
    }
    await fill('person-name', name);
    if (id === 'MA-026') {
      await click('save-person');
      assert.equal(await get('birth').getAttribute('aria-invalid'), 'true');
    }
    await fill('birth', birth);
    if (id === 'MA-014') {
      await page.locator('.match-hint').waitFor();
      await fill('external-id', ' ma-026 ');
      await click('save-person');
      assert.equal(await get('external-id').getAttribute('aria-invalid'), 'true');
      assert(await get('external-id').evaluate((el) => el === document.activeElement));
      await checkLayout(page, 'duplicate-id');
    }
    await fill('external-id', id);
    await click('save-person');
    await get('person-tests').waitFor();
    await click('tab-records');
  }
  await fill('search', 'MA-02');
  assert.equal(await get('person').count(), 1);
  await fill('search', 'MA-027');
  await page.locator('.empty button').click();
  assert.equal(await get('person').count(), 4);
  await checkLayout(page, 'records');
  const target = get('person').filter({ hasText: 'MA-026' });
  await fill('search', 'Minh Anh');
  assert.equal(await get('person').count(), 2);
  await page.setViewportSize({ width: 320, height: 350 });
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await target.focus();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const origin = await page.evaluate(() => window.scrollY);
  assert(origin > 0);
  await target.press('Enter');
  await page.locator('.back').click();
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-return-row'));
  assert.equal(await get('search').inputValue(), 'Minh Anh');
  assert(await target.evaluate((el) => el === document.activeElement));
  assert(Math.abs(origin - (await page.evaluate(() => window.scrollY))) < 2);
  await target.click();
  await checkLayout(page, 'record');
  await click('edit-person');
  await fill('person-notes', 'Ghi chú thử MA-026');
  await click('save-person');
  await page.locator('.profile-details').filter({ hasText: 'Ghi chú thử MA-026' }).waitFor();
  await click('delete-person');
  assert.match(await page.locator('dialog').innerText(), /MA-026/);
  await page.keyboard.press('Escape');
  await click('delete-person');
  await click('confirm-delete');
  await get('create').waitFor();
  await click('create');
  await fill('person-name', 'Người thử');
  await fill('birth', '1997-02-03');
  await fill('external-id', 'MA-026');
  await click('save-person');
  assert.equal(await get('external-id').getAttribute('aria-invalid'), 'true');
  await page.locator('.back').click();
  await click('trash');
  await checkLayout(page, 'restore');
  await get('restore').filter({ hasText: 'MA-026' }).click();
  await page.locator('.restore-success').filter({ hasText: 'MA-026' }).waitFor();
  await click('trash');
  await target.click();
  assert.match(await page.locator('.profile-details').innerText(), /MA-026/);
  await click('person-tests');
  assert.match(await get('choose').innerText(), /MA-026/);
  assert.match(await page.locator('.locked').innerText(), /120 FPS/);
  await menuChecks(page, 'clinic');
  await click('test-horizontal-saccades');
  assert.match(await get('visit-patient').innerText(), /MA-026/);
  assert.equal(await page.evaluate(() => window.captureCalls), 0);
  await checkLayout(page, 'before-camera', ['en']);
  await page.locator('.back').click();
  await page.locator('.back').click();
  assert.match(await page.locator('.record-profile .task-heading').innerText(), /MA-026/);
  await click('tab-settings');
  await checkLayout(page, 'settings');
  await click('settings-profile');
  await checkLayout(page, 'account');
  await click('settings-privacy');
  assert.equal(await page.locator('.setting-section[open]').count(), 1);
  await checkLayout(page, 'privacy');
  await click('tab-records');
  await target.click();
  await click('person-tests');
  for (const id of ['MA-014', 'ZZZZ', '1992-04-09']) {
    await click('choose');
    await get('person').filter({ hasText: id }).click();
    assert.match(await get('choose').innerText(), new RegExp(id));
    assert.equal(await get('individual').getAttribute('aria-expanded'), 'false');
    if (id === 'ZZZZ') await checkLayout(page, 'long-profile', ['vi']);
  }
  await click('choose');
  await page.locator('dialog .secondary').first().click();
  assert.doesNotMatch(await get('choose').innerText(), /1992-04-09/);

  // A shared browser can have matching record IDs under different clinicians.
  await t.logout();
  await t.login('b');
  await t.enter();
  assert.equal(await get('person').count(), 0);
  await click('create');
  await fill('person-name', 'Minh Anh');
  await fill('birth', '1997-02-03');
  await fill('external-id', 'MA-026');
  await click('save-person');
  await get('person-tests').waitFor();
  await t.logout();
  await t.login('a');
  await get('search').waitFor();
  await fill('search', 'MA-026');
  assert.equal(await get('person').count(), 2);
  const other = get('person').filter({ hasText: 'staff-b@example.invalid' });
  await other.click();
  await click('person-tests');
  assert.match(await get('choose').innerText(), /staff-b@example.invalid/);
  await click('choose');
  await get('person').filter({ hasText: 'MA-026', hasNotText: 'staff-b@example.invalid' }).click();
  assert.doesNotMatch(await get('choose').innerText(), /staff-b@example.invalid/);

  const sampleRoot = t.root + '/simulation';
  await buildSite(sampleRoot);
  assert(!(await readdir(sampleRoot)).includes('eye.jpg'));
  await copyFile('node_modules/axe-core/axe.min.js', sampleRoot + '/axe.js');
  simulation = await listen((req) => staticFile(sampleRoot, req.url));
  const sim = await t.context.newPage();
  sim.setDefaultTimeout(10000);
  await checkLoading(sim, simulation.url + '/?lang=vi');
  await sim.getByTestId('battery').waitFor();
  await sim.addScriptTag({ url: '/axe.js' });
  await menuChecks(sim, 'simulation');
  await sim.getByTestId('profile').click();
  await sim.getByRole('button', { name: /Minh Nguyễn/ }).click();
  assert.equal(await sim.getByTestId('individual').getAttribute('aria-expanded'), 'false');
  assert.match(await sim.getByTestId('profile').innerText(), /Minh Nguyễn/);
  t.assertClean();
  assert.deepEqual(problems, []);
  console.log(t.name, 'record identity, photo fallback, test selection and keyboard return passed');
} finally {
  if (problems.length) console.log(JSON.stringify(problems));
  simulation?.close();
  await t.finish();
}
