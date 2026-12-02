import assert from './assert';
import {
  CaptureCancelled,
  EyeTrackingNotReady,
  prepareRecording,
} from '../src/camera/recordingPreparation';
import { LivePupils, permitsEyeCapture, type LivePupilSample } from '../src/eyetracking/livePupils';

async function check() {
  let cancelled = false;
  let recorderStarts = 0;
  let release!: () => void;
  const capture = async (
    prepare?: Parameters<typeof prepareRecording>[1],
    eyesReady?: () => boolean,
  ) => {
    await prepareRecording(() => cancelled, prepare, eyesReady);
    recorderStarts++;
  };
  await capture();
  assert.equal(recorderStarts, 1);
  let stimulusStarts = 0;
  cancelled = false;
  const guarded = capture(async (isCancelled) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    if (isCancelled()) throw new CaptureCancelled('background/unmount during setup');
    stimulusStarts++;
  });
  await Promise.resolve();
  cancelled = true;
  release();
  try {
    await guarded;
    throw new Error('Expected no late stimulus after cancellation');
  } catch (error) {
    assert.ok(error instanceof CaptureCancelled);
  }
  assert.equal(stimulusStarts, 0);
  assert.equal(recorderStarts, 1);
  cancelled = true;
  let preparations = 0;
  try {
    await capture(() => {
      preparations++;
    });
    throw new Error('Expected cancellation before setup');
  } catch (error) {
    assert.ok(error instanceof CaptureCancelled);
  }
  assert.equal(preparations, 0);
  cancelled = false;
  const pending = capture(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  await Promise.resolve();
  cancelled = true;
  release();
  try {
    await pending;
    throw new Error('Expected cancellation during async viewport/clock setup');
  } catch (error) {
    assert.ok(error instanceof CaptureCancelled);
  }
  assert.equal(recorderStarts, 1);
  cancelled = false;
  const geometryError = new Error('viewport changed during countdown');
  try {
    await capture(async () => {
      throw geometryError;
    });
    throw new Error('Expected viewport rejection');
  } catch (error) {
    assert.equal(error, geometryError);
  }
  assert.equal(recorderStarts, 1);
  await capture(async () => {
    preparations++;
  });
  assert.equal(preparations, 1);
  assert.equal(recorderStarts, 2);

  const eyes = new LivePupils(true);
  const sample = (frameSequence: number, left = true, right = true): LivePupilSample => ({
    frameSequence,
    sampleAgeMs: 50,
    sampleStatus: 'face',
    faceFound: true,
    leftPupilX: left ? 0.25 : null,
    leftPupilY: left ? 0.45 : null,
    rightPupilX: right ? 0.75 : null,
    rightPupilY: right ? 0.45 : null,
    bitmapWidth: 560,
    bitmapHeight: 996,
  });
  let now = 100;
  eyes.beginPhase('preview', now);
  assert.ok(eyes.observe(sample(1), now));
  assert.equal(eyes.status(now), 'two');
  assert.equal(eyes.readiness(now), null);
  assert.equal(eyes.observe(sample(1), (now += 100)), false);
  assert.equal(eyes.readiness(now), null);
  assert.ok(eyes.observe(sample(2), (now += 200)));
  assert.equal(eyes.readiness(now), 'both');
  eyes.beginPhase('countdown', now);
  try {
    await capture(
      () => {
        eyes.observe(sample(3, false, true), (now += 300));
        eyes.observe(sample(4, false, true), (now += 300));
      },
      () => permitsEyeCapture(eyes.readiness(now), 'both'),
    );
    throw new Error('Expected recorder not to start after loss of one eye');
  } catch (error) {
    assert.ok(error instanceof EyeTrackingNotReady);
  }
  assert.equal(recorderStarts, 2);
  assert.equal(eyes.readiness(now), 'one');
  await capture(undefined, () => permitsEyeCapture(eyes.readiness(now), 'one'));
  assert.equal(recorderStarts, 3);

  eyes.beginPhase('recording', now);
  eyes.observe(sample(5), (now += 300));
  eyes.observe(sample(6, false, false), (now += 300));
  assert.equal(eyes.status(now), 'none');
  assert.equal(eyes.readiness(now), null);
  eyes.observe(sample(7), (now += 300));
  eyes.observe(sample(8), (now += 300));
  assert.equal(eyes.diagnostics()?.recording.maxLossMs, 300);
  assert.equal(eyes.diagnostics()?.preview.unavailable, 1);
  assert.equal(eyes.diagnostics()?.countdown.one, 2);
  assert.equal(eyes.diagnostics()?.recording.two, 3);
  now += 1300;
  assert.equal(eyes.status(now), 'waiting');
  assert.equal(eyes.readiness(now), null);
  assert.equal(eyes.observe({ ...sample(9), sampleAgeMs: 1000 }, now), false);
  eyes.reset();
  assert.equal(eyes.observe(sample(8), now), false);
  eyes.observe(sample(10, true, false), (now += 300));
  eyes.observe(sample(11, false, true), (now += 300));
  assert.equal(eyes.readiness(now), null);
  eyes.reset(true);
  assert.ok(eyes.observe(sample(1), now));
  assert.equal(eyes.readiness(now), null);
  console.log(
    'Live pupils: PASS (duplicates, late frames, one-eye assent, last-moment recheck, blink, reacquisition, new session)',
  );
  console.log(
    'Capture safety checks: PASS (async preparation, cancel/unmount race, viewport rejection before recorder start, retry)',
  );
}
void check();
