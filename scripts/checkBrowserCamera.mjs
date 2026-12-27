import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { listen } from './site.mjs';

const result = await build({
  bundle: true,
  write: false,
  platform: 'browser',
  entryPoints: ['src/camera/browserCamera.ts'],
  format: 'iife',
  globalName: 'testCamera',
});
const server = await listen((req) =>
  new URL(req.url).pathname === '/camera.js'
    ? new Response(result.outputFiles[0].contents, {
        headers: { 'Content-Type': 'application/javascript' },
      })
    : new Response(
        '<!doctype html><video muted playsinline></video><script src="/camera.js"></script>',
        { headers: { 'Content-Type': 'text/html' } },
      ),
);
let browser;
try {
  browser = await chromium.launch({
    timeout: 120000,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const page = await browser.newPage();
  await page.goto(server.url);
  const report = await page.evaluate(async () => {
    const video = document.querySelector('video');
    const feed = await window.testCamera.browserCamera.open(video, new AbortController().signal);
    const track = feed.stream.getVideoTracks()[0];
    const evidence = await feed.measure(3650);
    const readyState = track.readyState;
    feed.close();
    return { evidence, readyState, ended: track.readyState, cleared: video.srcObject === null };
  });
  assert.equal(report.readyState, 'live');
  assert.equal(report.ended, 'ended');
  assert.ok(report.cleared);
  assert.equal(report.evidence.requested, 120);
  assert.ok(report.evidence.frames > 2 && report.evidence.received > 0);
  if (report.evidence.received < 120) assert.notEqual(report.evidence.result, 'candidate');
  console.log(JSON.stringify({ syntheticDevice: true, engine: browser.version(), ...report }));
  for (const interrupt of [
    'hidden',
    'orientationchange',
    'ended',
    'mute',
    'owner',
    'removed',
    'second',
    'disable',
    'switched',
  ]) {
    const stopped = await page.evaluate(async (what) => {
      const video = document.querySelector('video');
      const controller = new AbortController();
      const feed = await window.testCamera.browserCamera.open(video, controller.signal);
      const track = feed.stream.getVideoTracks()[0];
      const active = feed.measure(5000).then(
        () => false,
        () => true,
      );
      if (what === 'hidden') {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
      } else if (what === 'orientationchange') window.dispatchEvent(new Event(what));
      else if (what === 'owner') controller.abort();
      else if (what === 'removed') feed.stream.removeTrack(track);
      else if (what === 'second') feed.stream.addTrack(track.clone());
      else if (what === 'disable') track.enabled = false;
      else if (what === 'switched') {
        const previous = track.getSettings();
        Object.defineProperty(track, 'getSettings', {
          value: () => ({ ...previous, deviceId: 'replacement' }),
        });
      } else track.dispatchEvent(new Event(what));
      return (
        (await active) &&
        feed.signal.aborted &&
        video.srcObject === null &&
        track.readyState === 'ended'
      );
    }, interrupt);
    assert.equal(stopped, true, interrupt);
  }
  // A programmed video track tests the receiver under a high delivery
  // rate without ever selecting a physical camera. Count what the browser
  // delivered. A requested or generated cadence is never hardware evidence.
  for (const cadence of [120, 60]) {
    const synthetic = await page.evaluate(async (rate) => {
      if (typeof MediaStreamTrackGenerator === 'undefined') return null;
      const track = new MediaStreamTrackGenerator({ kind: 'video' });
      const writer = track.writable.getWriter();
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 100;
      const ctx = canvas.getContext('2d');
      const original = navigator.mediaDevices.getUserMedia;
      let feed;
      let stopped = false;
      let count = 0;
      navigator.mediaDevices.getUserMedia = async () => new MediaStream([track]);
      async function generate() {
        const start = performance.now();
        let previous = -1;
        while (!stopped) {
          const slot = Math.floor(((performance.now() - start) * rate) / 1000);
          if (slot > previous) {
            previous = slot;
            ctx.fillStyle = 'teal';
            ctx.fillRect(0, 0, 160, 100);
            ctx.fillStyle = 'white';
            ctx.fillRect(slot % 150, 40, 10, 10);
            const image = new VideoFrame(canvas, { timestamp: Math.round((slot * 1e6) / rate) });
            try {
              await writer.write(image);
              count++;
            } finally {
              image.close();
            }
          }
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              Math.max(1, start + ((slot + 1) * 1000) / rate - performance.now()),
            ),
          );
        }
      }
      const source = generate();
      try {
        feed = await window.testCamera.browserCamera.open(
          document.querySelector('video'),
          new AbortController().signal,
        );
        const result = await feed.measure(3800);
        return { rate, count, result };
      } finally {
        stopped = true;
        await source.catch(() => {});
        feed?.close();
        track.stop();
        navigator.mediaDevices.getUserMedia = original;
        await writer.close().catch(() => {});
      }
    }, cadence);
    if (!synthetic) {
      console.log('Synthetic track generator unavailable.');
      break;
    }
    const { result, count } = synthetic;
    assert.ok(result.frames > 1 && result.frames <= count);
    assert.equal(result.requested, 120);
    assert.ok(result.received > 0);
    if (cadence < 120 || result.received < 120 || result.gaps || result.duplicates)
      assert.notEqual(result.result, 'candidate');
    console.log(JSON.stringify({ syntheticOnly: true, programmedFps: cadence, ...result }));
  }
  const denied = await page.evaluate(async () => {
    const video = document.querySelector('video');
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
    return window.testCamera.browserCamera.open(video, new AbortController().signal).then(
      () => false,
      (e) => e.name === 'NotAllowedError' && video.srcObject === null,
    );
  });
  assert.equal(denied, true);
  const late = await page.evaluate(async () => {
    const video = document.querySelector('video');
    const controller = new AbortController();
    let didStop = false,
      complete;
    navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) => {
        complete = resolve;
      });
    const result = window.testCamera.browserCamera
      .open(video, controller.signal)
      .catch((e) => e.name);
    controller.abort();
    complete({
      getTracks: () => [
        {
          stop() {
            didStop = true;
          },
        },
      ],
    });
    return (await result) === 'AbortError' && didStop && video.srcObject === null;
  });
  assert.ok(late);
  console.log(
    'Permission denial, late grant, tab, orientation, mute, end and abort passed. No physical evidence.',
  );
} finally {
  await browser?.close();
  server.close();
}
