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
      const stream = c.captureStream(test.limitTo30 ? 30 : 60);
      test.streams.push(stream);
      if (test.reportMode) {
        // Canvas tracks in WebKit omit this field. This synthetic track
        // declares its configured mode, without claiming sensor evidence.
        const track = stream.getVideoTracks()[0];
        const settings = track.getSettings.bind(track);
        Object.defineProperty(track, 'getSettings', {
          configurable: true,
          value: () => ({ ...settings(), frameRate: test.limitTo30 ? 30 : 60 }),
        });
      }
      let n = 0,
        lastDraw = -Infinity;
      const history = [];
      function tick() {
        if (!stream.active) return;
        if (
          test.mode === 'frozen' ||
          (test.slow && performance.now() - lastDraw < 65) ||
          (test.limitTo30 && performance.now() - lastDraw < 32) ||
          (test.fragmentedAt && (performance.now() - test.fragmentedAt) % 1000 < 90)
        ) {
          // Keep the track live. Only change the rate of the synthetic source.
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
        lastDraw = now;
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
            const dx = -(x - 0.5) * (test.drift ? -23 : 23),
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
    await destination
      .or(t.get('retry-start'))
      .or(t.get('analysis-busy'))
      .first()
      .waitFor({ timeout: 10000 });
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

// Simulate a suspended monotonic clock. Never adjust the stimulus or
// camera timestamps. The only acceptable outcome is a discarded attempt.
export async function interruptClock(t, offset) {
  await t.page.evaluate((offset) => {
    const now = Date.now;
    window.fixtureCamera.restoreClock = () => {
      Date.now = now;
    };
    Date.now = () => now() + offset;
  }, offset);
  try {
    await t.get('camera-error').filter({ hasText: 'Timing changed' }).waitFor({ timeout: 6000 });
  } finally {
    await t.page.evaluate(() => window.fixtureCamera.restoreClock());
  }
  assert.ok(await stopped(t));
  assert.equal(await t.get('lab-result').count(), 0);
  assert.equal(await t.get('replay').count(), 0);
}

// Only the isolated test page carries this load. Keep real browser clocks,
// video timestamps, detector, display callbacks and quality limits intact.
export async function cameraLoad(t, stallStart, workersRequested = 2) {
  await t.page.evaluate(
    async ({ stallStart, workersRequested }) => {
      const busy = (ms) => {
        const end = performance.now() + ms;
        while (performance.now() < end) {
          // Reproduce synchronous work during codec initialisation.
        }
      };
      const record = {
        prepared: [],
        started: [],
        stopped: 0,
        running: 0,
        pulses: Array(workersRequested).fill(0),
        last: Array(workersRequested).fill(0),
        maxSilence: Array(workersRequested).fill(0),
        ended: 0,
        startMs: null,
        since: performance.now(),
      };
      window.fixtureCamera.load = record;
      window.MediaRecorder = class extends MediaRecorder {
        constructor(...args) {
          super(...args);
          if (!stallStart) busy(180);
          record.prepared.push(performance.now());
          this.addEventListener('stop', () => record.stopped++);
        }
        start(...args) {
          const time = performance.now();
          record.started.push(time);
          if (stallStart) busy(180);
          super.start(...args);
          record.startMs = performance.now() - time;
        }
      };
      const workerCode = `
      const end = performance.now() + 600000;
      let pulse=performance.now();
      function work() {
        const until = performance.now() + 16;
        while (performance.now() < until) {}
        if(performance.now()-pulse>=250){
          pulse=performance.now();
          postMessage('working');
        }
        if (performance.now() < end) setTimeout(work, 4);
        else {postMessage('expired');close()}
      }
      postMessage('ready');
      work();
    `;
      const url = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
      const workers = Array.from({ length: workersRequested }, () => new Worker(url));
      window.fixtureCamera.endLoad = () => workers.forEach((w) => w.terminate());
      await Promise.all(
        workers.map(
          (w, i) =>
            new Promise((resolve, reject) => {
              w.onerror = () => {
                record.ended++;
                reject(Error('Load worker unavailable'));
              };
              w.onmessage = ({ data }) => {
                const now = performance.now();
                record.maxSilence[i] = Math.max(
                  record.maxSilence[i],
                  now - (record.last[i] || record.since),
                );
                record.last[i] = now;
                if (data === 'expired') {
                  record.ended++;
                  return;
                }
                if (data === 'working') {
                  record.pulses[i]++;
                  return;
                }
                if (data !== 'ready') return;
                record.running++;
                resolve();
              };
            }),
        ),
      );
      URL.revokeObjectURL(url);
    },
    { stallStart, workersRequested },
  );
}

export async function confirmLoad(t, workersRequested) {
  const evidence = await t.page.evaluate(() => {
    const load = window.fixtureCamera.load;
    const now = performance.now();
    const tail = load.last.map((last) => now - last);
    window.fixtureCamera.endLoad();
    return {
      running: load.running,
      pulses: load.pulses,
      tail,
      maxSilence: load.maxSilence,
      ended: load.ended,
      elapsed: now - load.since,
      recordings: load.started.length,
    };
  });
  console.log('Continuous load', JSON.stringify(evidence));
  assert.equal(evidence.running, workersRequested);
  assert.equal(evidence.ended, 0);
  assert.ok(evidence.elapsed < 600000);
  assert.ok(evidence.pulses.every((n) => n > 0));
  assert.ok(
    [...evidence.tail, ...evidence.maxSilence].every((v) => v < 1500),
    'Load worker stopped or UI thread blocked',
  );
  return evidence;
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

// Isolated test page only. The worker computes the real reply before one
// field is changed on its way to the host, without touching the video clock.
export async function installReplyFault(t) {
  await t.page.evaluate(() => {
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', ({ data }) => {
          const fixture = window.fixtureCamera;
          if (data?.kind !== 'frame' || !fixture.fault) return;
          const [left, right] = data.frame.eyes;
          if (fixture.fault === 'time') left.decodedPtsUs++;
          if (fixture.fault === 'index') right.frameIndex++;
          if (fixture.fault === 'side') left.eyeSide = right.eyeSide;
          if (fixture.fault === 'stamp') data.decodedPtsUs++;
          if (fixture.fault === 'missing') data.frame.eyes[1] = null;
          if (fixture.fault === 'repeat') delete data.same;
          fixture.fault = null;
        });
      }
    };
  });
}
