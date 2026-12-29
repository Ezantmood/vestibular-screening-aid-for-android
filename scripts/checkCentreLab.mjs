import './buildCentreLab.mjs';
import { chromium, webkit } from 'playwright';
import { strict as assert } from 'node:assert';
import { Buffer } from 'node:buffer';
import { pathToFileURL } from 'node:url';

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  const page = await browser.newPage({
    viewport: { width: engine === webkit ? 390 : 1280, height: 845 },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (req) => {
    if (!req.url().startsWith('file:')) errors.push('Nonlocal request');
  });
  const by = (id) => page.locator('#' + id);
  try {
    await page.goto(pathToFileURL('artifacts/eye-lab/doi-chieu-tam.html').href);
    assert.ok(await by('file').isDisabled());
    assert.ok(await by('choose').isDisabled());
    await by('consent').check();
    assert.ok(await by('choose').isEnabled());
    const input = async (visible) => {
      const url = await page.evaluate((visible) => {
        const canvas = document.createElement('canvas');
        canvas.width = 120;
        canvas.height = 68;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ddd';
        ctx.fillRect(0, 0, 120, 68);
        if (visible) {
          ctx.beginPath();
          ctx.arc(60, 34, 11, 0, Math.PI * 2);
          ctx.fillStyle = '#151515';
          ctx.fill();
        }
        return canvas.toDataURL();
      }, visible);
      const chooser = page.waitForEvent('filechooser');
      await by('choose').click();
      await (
        await chooser
      ).setFiles({
        name: 'sample.png',
        mimeType: 'image/png',
        buffer: Buffer.from(url.split(',')[1], 'base64'),
      });
      await by('eye').waitFor();
      assert.equal(await by('file').inputValue(), '');
      const rect = await by('eye').boundingBox();
      for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        await by('eye').click({
          position: {
            x: rect.width * (0.5 + 0.43 * Math.cos(angle)),
            y: rect.height * (0.5 + 0.37 * Math.sin(angle)),
          },
        });
      }
      await by('accept').click();
    };
    await input(true);
    await by('eye').click();
    assert.equal(await by('rows').innerText(), '');
    await by('accept').click();
    assert.equal(await by('eye').evaluate((c) => c.width), 0);
    assert.equal(await by('rows').locator('tr').count(), 4);
    const cells = await by('rows').locator('tr').first().locator('td').allInnerTexts();
    assert.ok(Number(cells[1]) < 1);
    await by('dual').check();
    await input(true);
    await by('eye').click();
    await by('accept').click();
    assert.ok(await by('accept').isDisabled());
    await by('missing').click();
    await by('accept').click();
    assert.match(await by('summary').innerText(), /1 ảnh bất đồng/);
    await by('dual').uncheck();
    await input(false);
    await by('missing').click();
    await by('accept').click();
    assert.match(await by('summary').innerText(), /1 ảnh không rõ/);
    assert.match(await by('count').innerText(), /^2 mẫu/);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await by('reset').click();
    assert.ok(await by('file').isDisabled());
    assert.equal(await by('rows').innerText(), '');
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      'Offline lab passed for synthetic labels, disagreement, hidden pupil and cleanup',
    );
  } finally {
    await browser.close();
  }
}
