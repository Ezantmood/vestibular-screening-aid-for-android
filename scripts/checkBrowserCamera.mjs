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
  for (const interrupt of ['hidden', 'orientationchange', 'ended', 'mute', 'owner']) {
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
      else track.dispatchEvent(new Event(what));
      return (
        (await active) &&
        feed.signal.aborted &&
        video.srcObject === null &&
        track.readyState === 'ended'
      );
    }, interrupt);
    assert.equal(stopped, true, interrupt);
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
