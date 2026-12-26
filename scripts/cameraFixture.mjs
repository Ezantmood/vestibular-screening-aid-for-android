import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { build } from 'esbuild';
// Installed only by Playwright on the isolated, synthetic project origin.
// Never request a real camera or open a real user account from this test.
export async function cameraFixture(t) {
  await t.page.addInitScript(() => {
    const test = { mode: 'deny', requests: [], streams: [], clipUrls: [], purged: [], head: 0 };
    window.fixtureCamera = test;
    const make = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const value = make(blob);
      if (blob.type?.startsWith('video/')) test.clipUrls.push(value);
      return value;
    };
    URL.revokeObjectURL = (value) => {
      test.purged.push(value);
      revoke(value);
    };
    async function media(constraints) {
      test.requests.push(constraints);
      if (test.mode === 'deny') throw new DOMException('Denied', 'NotAllowedError');
      if (test.mode === 'absent') throw new DOMException('Absent', 'NotFoundError');
      const c = document.createElement('canvas');
      const density = test.hd ? 2 : 1;
      c.width = 640 * density;
      c.height = 480 * density;
      const ctx = c.getContext('2d');
      ctx.scale(density, density);
      const stream = c.captureStream(60);
      test.streams.push(stream);
      let n = 0;
      const history = [];
      function tick() {
        if (!stream.active) return;
        if (test.mode === 'frozen') {
          // Keep this track live. It emits no new drawing after the freeze.
          requestAnimationFrame(tick);
          return;
        }
        ctx.fillStyle = test.mode === 'dark' ? '#080808' : '#bcdce3';
        ctx.fillRect(0, 0, 640, 480);
        const target = document.querySelector('.stage-board .dot');
        const rect = target?.parentElement?.getBoundingClientRect(),
          dot = target?.getBoundingClientRect();
        const visible = dot && rect && target.style.visibility === 'visible';
        const now = performance.now();
        history.push({
          x: visible ? (dot.x + 10 - rect.x) / rect.width : 0.5,
          y: visible ? (dot.y + 10 - rect.y) / rect.height : 0.5,
          now,
        });
        while (history.length > 1 && history[1].now < now - 215) history.shift();
        // Deliberately delayed reference response, with 50 ms of movement.
        const recent = history.filter((f) => f.now <= now - 165);
        const x = recent.reduce((sum, f) => sum + f.x, 0) / recent.length || 0.5;
        const y = recent.reduce((sum, f) => sum + f.y, 0) / recent.length || 0.5;
        if (['eye', 'lost', 'one', 'multiple'].includes(test.mode)) {
          const oval = (x, y, rx, ry, colour) => {
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
            ctx.fill();
          };
          oval(320, 240, 124, 147, '#efcba9');
          for (const cx of [262, 378]) {
            oval(cx, 218, 36, 15, '#faf8f7');
            if (test.mode === 'lost' || (test.mode === 'one' && cx === 262)) continue;
            const dx = -(x - 0.5) * 23,
              dy = (y - 0.5) * 11;
            oval(cx + dx, 218 + dy, 11, 11, '#8f9f92');
            oval(cx + dx, 218 + dy, 6, 6, '#151924');
          }
          oval(320, 256, 6, 10, '#be8a6a');
          oval(320, 310, 42, 5, '#994545');
          if (test.mode === 'multiple') {
            ctx.fillStyle = 'red';
            ctx.fillRect(0, 460, 20, 20);
          }
        }
        ctx.fillStyle = n % 2 ? '#266161' : '#f0bd48';
        ctx.fillRect(5 + (n++ % 63) * 10, 20, 10, 18);
        requestAnimationFrame(tick);
      }
      tick();
      return stream;
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: media },
    });
  });
  t.fixture.verified = true;
  await t.load();
  await t.login('a');
  await t.enter();
  await t.click('tab-tests');
}
// A last-moment tracking change may prevent the tap. Retry only on the
// explicit prompt, after the camera says it can start again.
export async function tapWhenReady(t, id) {
  const destination = t.get(id === 'calibrate' ? 'alignment' : 'board');
  for (let i = 0; i < 3; i++) {
    await t.click(id);
    await destination.or(t.get('retry-start')).waitFor({ timeout: 10000 });
    if (await destination.count()) return;
    console.log('Fresh tracking required at tap', id);
    await t.get('hint').filter({ hasText: 'Tracking' }).waitFor();
  }
  throw Error('Camera failed to stabilise at start');
}

export async function setInput(t, mode) {
  await t.page.evaluate((mode) => {
    window.fixtureCamera.mode = mode;
  }, mode);
}
export function stopped(t) {
  return t.page.evaluate(() =>
    window.fixtureCamera.streams.every(
      (s) => !s.active && s.getTracks().every((t) => t.readyState === 'ended'),
    ),
  );
}

export async function installDrawnLandmarks(t) {
  // Test build only. The production build has no code path to inject results.
  assert.ok(t.root.startsWith(resolve('artifacts/test-clinic') + '/'));
  await build({
    bundle: true,
    platform: 'browser',
    format: 'iife',
    entryPoints: ['web-clinic/capture/vision.worker.ts'],
    alias: { '@mediapipe/tasks-vision': resolve('scripts/fixtureLandmarks.mjs') },
    outfile: t.root + '/vision/worker.js',
  });
}
