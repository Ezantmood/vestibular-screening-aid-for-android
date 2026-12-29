import assert from './assert';
import { LiveAlignment, visibleSide } from '../src/eyetracking/calibration/liveAlignment';
import {
  CaptureCancelled,
  EyeTrackingNotReady,
  prepareRecording,
  checkRecordedFaces,
  RecordingFaceError,
} from '../src/camera/recordingPreparation';
import { LivePupils, permitsEyeCapture, type LivePupilSample } from '../src/eyetracking/livePupils';

async function check() {
  checkRecordedFaces([{ faceDetected: false }, { faceDetected: true, independentFaceCount: 1 }]);
  assert.throws(() =>
    checkRecordedFaces([
      { faceDetected: false, independentFaceCount: 1, error: 'face-disagreement' },
    ]),
  );
  for (const independentFaceCount of [undefined, null, 0, 2, 3]) {
    try {
      checkRecordedFaces([{ faceDetected: !independentFaceCount, independentFaceCount }]);
      throw Error('Expected single-face veto');
    } catch (e) {
      assert.ok(e instanceof RecordingFaceError && e.multiple === !!independentFaceCount);
    }
  }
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
  const guide = new LiveAlignment();
  const live = (seq: number, left = true, right = true) => ({
    ...sample(seq, left, right),
    faceLeft: 0.1,
    faceRight: 0.9,
    faceTop: 0.15,
    faceBottom: 0.85,
    leftEyeLandmark: left,
    rightEyeLandmark: right,
    leftEyeOpenProb: null,
    rightEyeOpenProb: null,
  });
  const slow = new LiveAlignment();
  slow.open(false);
  for (let i = 1; i <= 4; i++) slow.observe(live(i), i * 100);
  assert.equal(slow.available(400), 'both');
  // A result captured before the last good image revokes readiness, even
  // if the old observation would otherwise still look recent.
  slow.observe({ ...live(5), sampleAgeMs: 650 }, 500);
  assert.equal(slow.available(500), null);
  assert.equal(slow.lastImageTime, 350);
  for (let i = 6; i < 100; i++) {
    slow.observe({ ...live(i), sampleAgeMs: 650 }, i * 100);
    assert.equal(slow.available(i * 100), null);
  }
  assert.equal(slow.lastImageTime, 9250);
  for (let i = 100; i < 104; i++) slow.observe(live(i), i * 100);
  assert.equal(slow.available(10300), 'both');
  assert.equal(visibleSide(live(1, true, false), true), 'right');
  assert.equal(visibleSide(live(1, true, false), false), 'left');
  assert.equal(visibleSide(live(1, false, true), true), 'left');
  guide.open(true);
  for (let i = 1; i <= 4; i++) guide.observe(live(i, true, false), i * 100);
  assert.equal(guide.available(400), 'right');
  assert.equal(guide.choose('left', 400), false);
  assert.ok(guide.choose('right', 400));
  guide.observe(live(5, false, true), 500);
  assert.equal(guide.hint(500), 'SIDE');
  assert.equal(guide.available(500), null);
  guide.requireNew(550);
  for (let i = 6; i <= 9; i++) guide.observe(live(i), i * 100);
  assert.equal(guide.ready(900), false);
  guide.observe(live(10), 1000);
  assert.equal(guide.available(1000), 'right');
  guide.observe(live(10), 1390);
  assert.equal(guide.ready(1401), false);
  guide.observe({ ...live(11), sampleAgeMs: 600 }, 1600);
  assert.equal(guide.available(1600), null);
  assert.equal(guide.lastImageTime, 1000);
  assert.equal(guide.hint(1600), 'WAIT');
  // A delayed duplicate must not move the camera heartbeat to receipt time.
  guide.observe({ ...live(11), sampleAgeMs: 50 }, 1610);
  assert.equal(guide.lastImageTime, 1000);
  guide.observe({ ...live(12), dark: true }, 1700);
  assert.equal(guide.hint(1700), 'DARK');
  guide.observe({ ...live(13), faceFound: false, sampleStatus: 'no-face' }, 1800);
  assert.equal(guide.hint(1800), 'NO_FACE');
  guide.observe({ ...live(14), sampleStatus: 'detector-error' }, 1900);
  assert.equal(guide.lastImageTime, 1850);
  assert.equal(guide.available(1900), null);
  guide.observe({ ...live(15), sampleStatus: 'repeated-frame' }, 2000);
  assert.equal(guide.lastImageTime, 1850);
  guide.observe({ ...live(16), sampleStatus: 'multiple-faces' }, 2100);
  guide.releaseSelection();
  for (let i = 15; i < 20; i++) guide.observe(live(i), i * 100 + 500);
  assert.ok(guide.unsafe);
  assert.equal(guide.available(2400), null);
  guide.open(false);
  for (let i = 1; i <= 4; i++) guide.observe(live(i), i * 100);
  assert.ok(guide.choose('both', 400));
  guide.observe(live(5, false, true), 500);
  assert.equal(guide.available(500), null);
  assert.equal(guide.hint(500), 'SIDE');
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
