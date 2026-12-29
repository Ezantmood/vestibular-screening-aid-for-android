// Computer-generated camera timelines only. No hardware qualification.
import assert from './assert';
import { FrameRateMeter } from '../src/camera/frameRate';
import { fixture, syntheticRecord } from './measurementFixture';
import { BATTERY, type ExamSession, type ClinicProfile } from '../src/clinic/types';
import {
  eligibleNativeResult,
  nativeTrial,
  nativeTrialSource,
  trialEvidence,
} from '../src/clinic/nativeMeasurement';
import { mergeRecordedSessions, savedTrialSet } from '../src/clinic/battery';
import { reportHtml } from '../src/clinic/reportHtml';
import { hasPairedEyes, summarizeEyeSignal } from '../src/clinic/trace';
import { visibleSessions, traceFromSamples } from '../src/clinic/rules';
import { alignedTrialModes, trialModes, collectFixedModes } from '../src/camera/fixedModes';
import { measured, webTrial, reviewable } from '../web-clinic/capture/measurement';
import { analyseTrial, analyseRecording, noteRuler } from '../web-clinic/capture/analyse';
import { emptyChart, decodeChart, applyChange, viewFor, type Result } from '../web-clinic/records';

const who = { uid: 'synthetic', email: 'synthetic@example.invalid', emailVerified: true };
const profile: ClinicProfile = {
  ...who,
  role: 'clinician',
  name: 'Test',
  workplace: '',
  specialty: '',
};
const chart = emptyChart();
applyChange(chart, who, { type: 'open', lang: 'vi', login: true });
const original = { frames: 234, points: 14, recordedAt: '2026-01-01T00:00:00.000Z' };
chart.settingsByUid[who.uid].lastCalibration = original;
function trial(id: ExamSession['testId'], hz = 30, relative = true): Result {
  const request = fixture(id, hz);
  for (const frame of request.tape.frames) delete frame.sensor;
  if (relative) request.mapper = null;
  if (analyseRecording(request)) throw Error('Unverified trial accepted as verified');
  const result = analyseTrial(request);
  if (!result) throw Error('Trial rejected ' + id + ' ' + hz + ' hz relative ' + relative);
  assert.ok(webTrial(result));
  assert.ok(!webTrial({ ...result, mapping: 'checked', mode: 'left' }));
  if (result.calibration)
    assert.ok(
      !webTrial({
        ...result,
        mapping: 'checked',
        calibration: { ...result.calibration, points: 9 },
      }),
    );
  assert.ok(!measured(result));
  assert.equal(result.quality, 'RECORDED');
  assert.ok(!result.proof && result.rows.every((row) => row.flag === 'unscored'));
  return result;
}
for (const fps of [29.97, 30, 60, 90, 119.999, 120, 239.999, 240]) {
  const result = trial('smooth-pursuit', fps);
  assert.ok(result.analysedFrames > 0);
  assert.ok(result.rows.length > 0);
  assert.ok(!reviewable({ ...result, quality: 'GOOD_DATA' }));
  assert.ok(!reviewable({ ...result, trial: undefined }));
  assert.ok(!reviewable({ ...result, rows: result.rows.map((r) => ({ ...r, flag: 'green' })) }));
  assert.ok(
    !reviewable({ ...result, patientId: null, analysedFrames: result.evidence.frames + 1 }),
  );
  assert.ok(!reviewable({ ...result, fps: result.fps! + 1 }));
  const mode = { lensFacing: 'FRONT', fpsMin: Math.ceil(fps), fpsMax: Math.ceil(fps) };
  const src = nativeTrialSource(
    mode,
    Array.from({ length: 300 }, (_, i) => Math.round((i * 1e6) / fps)),
    true,
  );
  const native: ExamSession = {
    id: 'test-' + fps,
    trial: 'android-v1',
    testId: 'smooth-pursuit',
    patientId: null,
    ownerUid: who.uid,
    quality: 'RECORDED',
    fps,
    durationMs: 10000,
    trace: result.trace,
    signal: result.signal,
    clinicianNote: 'Trial only',
    rows: result.rows,
    deviceModel: 'android',
    npcCm: null,
    createdAt: result.createdAt,
    calibration: result.calibration,
    nativeSource: src,
  };
  assert.ok(nativeTrial(native) && !eligibleNativeResult(native));
  const mapped = {
    ...native,
    rows: [{ ...native.rows[0], id: 'gain-left', label: 'Pursuit gain (left)', source: undefined }],
    nativeSource: { ...src, coordinates: 'screen' as const },
  };
  assert.ok(!nativeTrial({ ...native, rows: mapped.rows }));
  assert.ok(!nativeTrial({ ...mapped, calibration: original, rows: native.rows }));
  assert.ok(!nativeTrial({ ...mapped, calibration: original, trace: mapped.trace.slice(0, 1) }));
  assert.ok(!nativeTrial({ ...mapped, calibration: { ...original, points: 9 } }));
  assert.ok(nativeTrial({ ...mapped, calibration: original }));
  assert.ok(!nativeTrial({ ...native, trial: undefined }));
  assert.ok(!nativeTrial({ ...native, quality: 'GOOD_DATA' }));
  assert.ok(!nativeTrial({ ...native, nativeSource: undefined }));
  assert.ok(!nativeTrial({ ...native, nativeSource: { ...src, limitation: 'timing' } }));
  if (fps === 239.999) assert.ok(trialEvidence(native, 'vi').includes('239.99 FPS'));
  const html = reportHtml({
    profile,
    patient: null,
    session: native,
    lang: 'vi',
    disclaimer: 'DO_NOT_PRINT',
  });
  assert.ok(
    html.includes('Thử nghiệm') &&
      html.includes('Không dùng để chẩn đoán') &&
      html.includes('Tệp') &&
      !html.includes('DO_NOT_PRINT'),
  );
  assert.throws(() =>
    reportHtml({
      profile,
      patient: null,
      session: { ...native, ownerUid: 'other' },
      disclaimer: '',
    }),
  );
  assert.throws(() =>
    reportHtml({
      profile,
      patient: null,
      session: native,
      additionalSessions: [result],
      disclaimer: '',
    }),
  );
  assert.equal(visibleSessions([native], 'admin', 'other').length, 0);
  const a = { ...native, batteryId: 'my-set' };
  const merged = mergeRecordedSessions([a], [{ ...a, id: 'second', clinicianNote: '' }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].clinicianNote, 'Trial only');
  const b: ExamSession = { ...a, testId: 'horizontal-saccades', id: 'b' };
  const first = mergeRecordedSessions([a], [a, b]);
  const second = mergeRecordedSessions(first, [{ ...a, id: 'retake' }, b]);
  assert.equal(savedTrialSet(second, second[0])[0].id, a.id);
  assert.equal(savedTrialSet(second, second[2])[0].id, 'retake');
  assert.equal(savedTrialSet(second.slice(1), second[1]).length, 0);
  assert.throws(() => mergeRecordedSessions([], [a, { ...b, ownerUid: 'other' }]));
  assert.ok(!nativeTrial({ ...native, nativeSource: { ...src, analysedFrames: 0 } }));
}
const samples = Array.from({ length: 100 }, (_, i) => ({
  tMs: 30 * i,
  x: i === 4 ? null : 1,
  y: i === 4 ? null : 2,
}));
assert.equal(traceFromSamples('left', samples, 10).points[1].x, null);
assert.equal(traceFromSamples('left', samples, 10).points[2].x, 1);
const broken = nativeTrialSource(
  { lensFacing: 'BACK', fpsMin: 15, fpsMax: 30 },
  [1, 33421, 33421],
  true,
);
assert.equal(broken.limitation, 'timing');
assert.equal(broken.analysedHz, null);
const modeProbe = [
  {
    cameraId: '0',
    lensFacing: 'FRONT',
    sensorOrientation: 90,
    recordingSizes: [{ width: 1280, height: 720 }],
    aeFpsRanges: [
      { min: 15, max: 30 },
      { min: 30, max: 30 },
      { min: 30, max: 60 },
    ],
    highSpeedVideoSizes: [],
    constrainedHighSpeedVideoSupported: false,
  },
] as unknown as Parameters<typeof trialModes>[0];
assert.equal(collectFixedModes(modeProbe).length, 0);
assert.equal(trialModes(modeProbe)[0].fpsMin, 30);
assert.equal(trialModes(modeProbe)[1].fpsMax, 60);
const selected = trialModes(modeProbe)[0];
assert.equal(alignedTrialModes(modeProbe, { ...selected, label: 'renamed' }).length, 1);
for (const mismatch of [
  { cameraId: '1' },
  { lensFacing: 'BACK' },
  { sensorOrientation: 270 },
  { fpsMin: 15 },
  { width: 640 },
  { height: 480 },
])
  assert.equal(alignedTrialModes(modeProbe, { ...selected, ...mismatch }).length, 0);
const entries = BATTERY.map((testId) => ({ ...trial(testId), batteryId: 'first-set' }));
for (const [testId, dependent] of [
  ['vertical-saccades', 'acc-v'],
  ['okn', 'okn-gain'],
] as const) {
  const item = entries.find((r) => r.testId === testId)!;
  assert.ok(item.rows.some((row) => row.id === dependent && row.value === '—'));
  assert.ok(
    !webTrial({
      ...item,
      rows: item.rows.map((row) => (row.id === dependent ? { ...row, value: '0.8' } : row)),
    }),
  );
}
const draft = { id: 'first-set', patientId: null, plan: BATTERY, skipped: [], entries };
applyChange(chart, who, { type: 'checkpoint', value: draft });
assert.equal(decodeChart(JSON.stringify(chart)).drafts.length, 1);
assert.throws(() =>
  applyChange(chart, who, {
    type: 'results',
    entries: [entries[0], { ...syntheticRecord('horizontal-saccades'), batteryId: 'first-set' }],
  }),
);
applyChange(chart, who, { type: 'results', entries, draftId: 'first-set' });
assert.equal(chart.drafts.length, 0);
assert.equal(chart.settingsByUid[who.uid].lastCalibration, original);
assert.equal(decodeChart(JSON.stringify(chart)).sessions.length, 6);
for (const id of [...BATTERY, 'npc'] as const) trial(id, 30, false);
const repeat = fixture('smooth-pursuit', 30);
repeat.mapper = null;
const meter = new FrameRateMeter();
for (const f of repeat.tape.frames) {
  delete f.sensor;
  meter.add(f.decodedPtsUs, f.receivedMs);
}
repeat.tape.frames[60].repeated = true;
repeat.tape.evidence = meter.report('track-processor', 30, repeat.stoppedAt, 1);
const afterRepeat = analyseTrial(repeat);
if (!afterRepeat) throw Error('A single repeated frame incorrectly blocked an unscored trial');
assert.equal(afterRepeat.capture?.sameImages, 1);
assert.equal(afterRepeat.evidence.frames, 299);
assert.equal(afterRepeat.analysedFrames, 299);
assert.ok(afterRepeat.trace.every((eye) => eye.points[60].x === null && eye.points[60].y === null));
assert.ok(!measured(afterRepeat));
assert.ok(webTrial(afterRepeat));
assert.ok(!webTrial({ ...afterRepeat, evidence: { ...afterRepeat.evidence, duplicates: 0 } }));
const npc = trial('npc');
assert.ok(hasPairedEyes(npc.trace));
const single = npc.trace.map((e) =>
  e.eyeSide === 'left' ? e : { ...e, points: e.points.map((p) => ({ ...p, x: null, y: null })) },
);
assert.ok(!hasPairedEyes(single));
assert.ok(!webTrial({ ...npc, trace: single, signal: summarizeEyeSignal(single) }));
assert.throws(() => applyChange(chart, who, { type: 'results', entries: [npc] }));
assert.throws(() => noteRuler(npc, '41'));
const ruler = noteRuler(npc, '4,7');
applyChange(chart, who, { type: 'results', entries: [ruler] });
assert.equal(ruler.npcCm, 4.7);
const old = fixture('smooth-pursuit', 30);
old.tape.frames[9].eyes![0].frameIndex++;
assert.equal(analyseTrial(old), null);
const gap = fixture('smooth-pursuit', 30);
gap.mapper = null;
for (const frame of gap.tape.frames.slice(30, 65)) {
  delete frame.eyes;
  delete frame.latencyMs;
}
const partial = analyseTrial(gap);
assert.equal(partial?.capture?.invalidReason, 'interruption');
assert.equal(partial?.rows.length, 0);
const patient = {
  id: 'fake',
  ownerUid: who.uid,
  name: 'Fictional',
  birthDate: '1990-01-01',
  sex: 'unspecified' as const,
  externalId: 'DEM-1',
  notes: '',
  createdAt: original.recordedAt,
  updatedAt: original.recordedAt,
  deletedAt: null,
};
chart.patients.push(patient);
for (const note of ['first', 'second'])
  applyChange(chart, who, {
    type: 'results',
    entries: [{ ...trial('smooth-pursuit'), patientId: patient.id, clinicianNote: note }],
  });
const reopened = decodeChart(JSON.stringify(chart));
assert.equal(reopened.sessions.filter((r) => r.patientId === patient.id).length, 2);
assert.equal(reopened.sessions.at(-2)?.clinicianNote, 'first');
reopened.patients[0].deletedAt = new Date().toISOString();
assert.throws(() =>
  applyChange(reopened, who, {
    type: 'results',
    entries: [{ ...trial('smooth-pursuit'), patientId: patient.id }],
  }),
);
assert.equal(viewFor(reopened, who, 1).sessions.length, 7);
console.log(
  'Camera trials passed across both platforms, seven protocols, rates, privacy, history and PDF boundaries.',
);
