import { parseVault } from '../src/clinic/vaultData';
import assert from './assert';
import { decryptJson, encryptJson, newVaultKey } from '../src/clinic/crypto';
import { readingFor, t } from '../src/clinic/copy';
import { feedbackContent, FEEDBACK_LIMITS } from '../src/clinic/feedback';
import {
  extendedQuality,
  extendedRows,
  relativeCoreRows,
  parseNpcCm,
  positionAt,
  screenScoredTest,
  dotOffset,
  stimulusMoved,
  verticalJumpSteps,
} from '../src/clinic/protocols';
import {
  LOGO_MAX_BYTES,
  bytesToBase64,
  logoBytesMatch,
  logoMarkup,
  logoMime,
  logoRejection,
} from '../src/clinic/logo';
import { reportHtml } from '../src/clinic/reportHtml';
import { brandPaths, nativeSignalChart } from '../src/clinic/design';
import { guideFrames } from '../src/clinic/guide';
import {
  daysLeft,
  deletedPatients,
  downsample,
  ensureProfile,
  flagAtLeast,
  flagAtMost,
  flagRatio,
  isPurged,
  meanOrNull,
  npcBreak,
  oknAsymmetry,
  ownedPatients,
  patientFieldError,
  purgePatients,
  qualityRank,
  rowsFromEyeTest,
  searchPatients,
  separationSeries,
  setRole,
  slowPhaseVelocity,
  stepAccuracy,
  traceFromSamples,
  visiblePatients,
} from '../src/clinic/rules';
import { orderedBattery, mergeRecordedSessions, keepPrevious } from '../src/clinic/battery';
import { signalLabel } from '../src/clinic/reportValues';
import { summarizeEyeSignal, tracesFromProcessed } from '../src/clinic/trace';
import {
  BATTERY,
  DAY_MS,
  type ClinicTestId,
  type ExamSession,
  type EyeTrace,
  type Patient,
} from '../src/clinic/types';
import type { EyeTestResult } from '../src/tests/metrics/types';

const now = Date.UTC(2026, 9, 20);

function patient(partial: Partial<Patient> & Pick<Patient, 'id' | 'name'>): Patient {
  return {
    ownerUid: 'clinician-1',
    birthDate: '1990-01-02',
    sex: 'female',
    externalId: '',
    notes: '',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    deletedAt: null,
    ...partial,
  };
}

function trace(points: EyeTrace['points'], eyeSide: 'left' | 'right' = 'left'): EyeTrace {
  return { eyeSide, points };
}

function checks() {
  const illustrated = guideFrames('anti-saccade');
  assert.ok(illustrated[0].x === 0.5 && illustrated[1].x < 0.5 && illustrated[2].x > 0.5);
  assert.equal(
    guideFrames('okn')
      .map((p) => p.stripe)
      .join(','),
    'left,right',
  );
  assert.equal(
    guideFrames('npc')
      .map((p) => p.near)
      .join(','),
    '0,1,0',
  );
  assert.equal(guideFrames('gaze-nystagmus').length, 5);
  const feedback = {
    kind: 'feedback' as const,
    message: '   ',
    screen: 'Cài đặt',
    steps: 'Mở app',
  };
  assert.equal(feedbackContent(feedback), null);
  assert.equal(
    feedbackContent({ ...feedback, message: 'a'.repeat(FEEDBACK_LIMITS.message + 1) }),
    null,
  );
  const idea = feedbackContent({ ...feedback, message: '  Góp ý thử  ' });
  assert.equal(idea?.message, 'Góp ý thử');
  assert.equal(idea?.screen, '');
  assert.equal(idea?.steps, '');
  const bug = feedbackContent({ ...feedback, kind: 'bug', message: 'Lỗi thử' });
  assert.equal(bug?.screen, 'Cài đặt');
  assert.equal(bug?.steps, 'Mở app');
  assert.equal(
    feedbackContent({ ...feedback, kind: 'bug', message: 'Lỗi', screen: 'a'.repeat(101) }),
    null,
  );

  const key = newVaultKey();
  const text = '{"name":"Nguyễn Văn A"}';
  const sealed = encryptJson(key, text);
  const again = encryptJson(key, text);
  assert.notEqual(sealed, again);
  assert.equal(decryptJson(key, sealed), text);
  assert.throws(() => decryptJson(key, sealed.slice(0, -4) + 'xxxx'));
  assert.throws(() => decryptJson(newVaultKey(), sealed));

  assert.equal(flagAtLeast(0.8, 0.8, 0.6), 'green');
  assert.equal(flagAtLeast(0.6, 0.8, 0.6), 'yellow');
  assert.equal(flagAtLeast(0.59, 0.8, 0.6), 'red');
  assert.equal(flagAtLeast(null, 0.8, 0.6), 'unscored');
  assert.equal(flagAtMost(300, 300, 400), 'green');
  assert.equal(flagAtMost(401, 300, 400), 'red');
  assert.equal(flagRatio(1.1, 0.15, 0.25), 'green');
  assert.equal(flagRatio(1.2, 0.15, 0.25), 'yellow');
  assert.equal(flagRatio(1.4, 0.15, 0.25), 'red');

  const rows = rowsFromEyeTest(
    {
      pursuit: [{ eyeSide: 'left', pursuitGain: 0.9, catchUpCandidateCount: 2 }],
      saccades: [
        {
          eyeSide: 'left',
          medianLatencyMs: 500,
          medianAccuracy: 1.02,
          medianPeakVelocityPerSecond: 2,
        },
      ],
    } as EyeTestResult,
    'adult',
  );
  assert.equal(rows.find((row) => row.id === 'gain-left')?.flag, 'green');
  assert.equal(rows.find((row) => row.id === 'lat-left')?.flag, 'red');
  assert.equal(rows.find((row) => row.id === 'vel-left')?.flag, 'unscored');
  assert.equal(rows.find((row) => row.id === 'vel-left')?.unit, 'viewport/s');

  const sampled = downsample([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3);
  assert.equal(sampled[0], 0);
  assert.equal(sampled[sampled.length - 1], 9);
  const down = traceFromSamples('right', [
    { tMs: 0, x: null, y: null },
    { tMs: 10, x: 0.2, y: 0.4 },
  ]);
  assert.equal(down.points.length, 2);
  assert.equal(down.points[0]?.x, null);
  assert.equal(down.eyeSide, 'right');

  const processed = tracesFromProcessed([
    {
      eyeSide: 'left',
      samples: [
        { raw: { decodedPtsUs: 1_000_000 }, processedX: 0.1, processedY: 0.2 },
        { raw: { decodedPtsUs: 1_050_000 }, processedX: 0.3, processedY: null },
      ],
    },
  ]);
  assert.equal(processed[0]?.points[1]?.tMs, 50);
  assert.equal(processed[0]?.points[1]?.x, 0.3);

  const vertical = trace([
    { tMs: 900, x: 0.5, y: 0.5 },
    { tMs: 1300, x: 0.5, y: 0.22 },
  ]);
  const step = verticalJumpSteps()[0];
  assert.ok(step);
  const accuracy = stepAccuracy(vertical, 'y', [step]).accuracy;
  assert.ok(accuracy !== null && Math.abs(accuracy - 1) < 1e-6);

  const anti = trace([
    { tMs: 900, x: 0.5, y: 0.5 },
    { tMs: 1200, x: 0.62, y: 0.5 },
  ]);
  const aligned = extendedRows(
    'anti-saccade',
    [anti],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    true,
  );
  assert.equal(aligned[0]?.value, '0.00');
  const hidden = extendedRows(
    'vertical-saccades',
    [vertical],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    false,
  );
  assert.equal(hidden[0]?.flag, 'unscored');
  assert.equal(screenScoredTest('vertical-saccades'), true);
  assert.equal(screenScoredTest('anti-saccade'), true);
  assert.equal(screenScoredTest('gaze-nystagmus'), false);
  assert.equal(screenScoredTest('okn'), false);
  assert.equal(screenScoredTest('npc'), false);
  const antiStart = positionAt('anti-saccade', 0);
  assert.equal(stimulusMoved(antiStart, positionAt('anti-saccade', 500)), false);
  assert.equal(stimulusMoved(antiStart, positionAt('anti-saccade', 1000)), true);
  assert.equal(dotOffset(0.5, 200, 36), 82);
  assert.equal(dotOffset(Number.NaN, 200, 36), 0);
  assert.equal(hidden[0]?.value, '—');
  const hiddenAnti = extendedRows(
    'anti-saccade',
    [anti],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    false,
  );
  assert.equal(hiddenAnti[0]?.flag, 'unscored');
  assert.equal(hiddenAnti[0]?.value, '—');

  // The clinical path uses actual presented targets and leaves a lost response missing.
  const horizontal = trace(
    Array.from({ length: 100 }, (_, index) => ({
      tMs: 850 + index * 10,
      x: index < 35 ? 0.5 : 0.62,
      y: 0.5,
    })),
  );
  const jump = [
    { tMs: 0, x: 0.5, y: 0.5, stripe: null },
    { tMs: 1000, x: 0.78, y: 0.5, stripe: null },
  ];
  const relativeJump = relativeCoreRows(
    'horizontal-saccades',
    [horizontal, { ...horizontal, eyeSide: 'right' }],
    jump,
  );
  assert.equal(relativeJump[0]?.value, '200');
  assert.equal(relativeJump[0]?.source, 'estimated');
  assert.equal(relativeJump[1]?.unit, 'eye-width/s');
  assert.equal(relativeJump[2]?.value, '1');
  const interrupted = trace(
    horizontal.points.map((point) =>
      point.tMs >= 1070 && point.tMs <= 1100 ? { ...point, x: null } : point,
    ),
  );
  assert.equal(relativeCoreRows('horizontal-saccades', [interrupted], jump).length, 0);
  assert.equal(relativeCoreRows('horizontal-saccades', [horizontal], []).length, 0);

  const motion = Array.from({ length: 251 }, (_, index) => ({
    x: 0.5 + 0.28 * Math.sin(index / 30),
    y: 0.5,
    tMs: index * 10,
    stripe: null,
  }));
  const pursuit = trace(motion.map(({ x, y, tMs }) => ({ x: 0.18 + x * 0.6, y, tMs })));
  const follow = relativeCoreRows('smooth-pursuit', [pursuit], motion);
  assert.equal(follow[0]?.value, '1.00');
  assert.equal(follow[0]?.flag, 'unscored');
  assert.equal(
    relativeCoreRows('smooth-pursuit', [trace(pursuit.points.slice(0, 40))], motion).length,
    0,
  );

  const evidence = summarizeEyeSignal([
    trace([
      { tMs: 0, x: 0.2, y: 0.2 },
      { tMs: 10, x: 0.2, y: 0.2 },
      { tMs: 100, x: null, y: null },
      { tMs: 200, x: 0.2, y: 0.3 },
    ]),
    trace(
      [
        { tMs: 0, x: 0.2, y: 0.2 },
        { tMs: 10, x: 0.3, y: 0.2 },
      ],
      'right',
    ),
  ]);
  assert.equal(evidence.observedFrames, 3);
  assert.equal(evidence.observedMs, 10);
  assert.ok(signalLabel('vi', { signal: evidence })?.includes('3 khung hình'));
  assert.ok(
    signalLabel('vi', { signal: { observedFrames: 0, observedMs: 0 } })?.includes('mất dấu'),
  );

  const skipped = (testId: ClinicTestId): ExamSession => ({
    id: testId,
    patientId: null,
    ownerUid: 'local',
    testId,
    createdAt: '2026-12-02T00:00:00Z',
    quality: 'INVALID',
    issue: 'skipped',
    rows: [],
    trace: [],
    clinicianNote: '',
    deviceModel: 'Android',
    durationMs: null,
    fps: null,
    npcCm: null,
  });
  const pursuitResult = {
    ...skipped('smooth-pursuit'),
    id: 'actual-pursuit',
    quality: 'RECORDED' as const,
    issue: undefined,
    rows: follow,
  };
  const set = orderedBattery(BATTERY, { 'smooth-pursuit': pursuitResult }, skipped);
  assert.equal(set.length, 6);
  assert.equal(set[0], pursuitResult);
  assert.equal(set[5]?.issue, 'skipped');
  const repeat = { ...skipped('okn'), id: 'actual-okn', issue: undefined, signal: evidence };
  const replaced = orderedBattery(
    BATTERY,
    { 'smooth-pursuit': pursuitResult, okn: repeat },
    skipped,
  );
  assert.equal(replaced[0], pursuitResult);
  assert.equal(replaced[5], repeat);
  const savedAttempt = { ...pursuitResult, batteryId: 'set-1', clinicianNote: 'original' };
  const newAttempt = { ...savedAttempt, id: 'repeat', clinicianNote: 'new' };
  const failed = { ...newAttempt, quality: 'INVALID' as const, rows: [] };
  const untouched = { ...repeat, batteryId: 'set-1' };
  const original = [savedAttempt, untouched];
  assert.ok(keepPrevious(savedAttempt, failed));
  assert.ok(keepPrevious(savedAttempt, { ...newAttempt, rows: [] }));
  assert.equal(keepPrevious(savedAttempt, newAttempt), false);
  assert.throws(() => mergeRecordedSessions(original, [failed], original));
  assert.throws(() => mergeRecordedSessions(original, [newAttempt]));
  assert.throws(() =>
    mergeRecordedSessions(original, [newAttempt], [{ ...savedAttempt, clinicianNote: 'stale' }]),
  );
  assert.throws(() =>
    mergeRecordedSessions(original, [{ ...newAttempt, ownerUid: 'other' }], original),
  );
  assert.throws(() =>
    mergeRecordedSessions(original, [{ ...newAttempt, patientId: 'other' }], original),
  );
  assert.throws(() =>
    mergeRecordedSessions(original, [{ ...savedAttempt, batteryId: 'other' }], original),
  );
  assert.throws(() => mergeRecordedSessions([...original, newAttempt], [newAttempt], original));
  const merged = mergeRecordedSessions(original, [newAttempt, untouched], [savedAttempt]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0], newAttempt);
  assert.equal(merged[1], untouched);
  assert.equal(original[0].clinicianNote, 'original');
  assert.equal(
    mergeRecordedSessions(original, [{ ...savedAttempt, clinicianNote: 'stale' }])[0],
    savedAttempt,
  );
  assert.equal(
    mergeRecordedSessions([pursuitResult], [{ ...pursuitResult, id: 'different' }]).length,
    2,
  );
  assert.equal(
    mergeRecordedSessions([{ ...skipped('smooth-pursuit'), batteryId: 'set-1' }], [newAttempt])[0],
    newAttempt,
  );
  const batteryPdf = reportHtml({
    profile: null,
    patient: null,
    session: replaced[0],
    additionalSessions: replaced.slice(1),
    disclaimer: '',
    lang: 'vi',
  });
  assert.equal((batteryPdf.match(/<section>/g) ?? []).length, 6);
  assert.ok(batteryPdf.includes('tương đối'));
  assert.ok(batteryPdf.includes('Bài này đã được bỏ qua'));
  assert.ok(batteryPdf.includes('3 khung hình'));

  const drift = trace(
    Array.from({ length: 20 }, (_, index) => ({
      tMs: 1500 + index * 50,
      x: 0.4 + index * 0.001,
      y: 0.5,
    })),
  );
  const slow = slowPhaseVelocity(drift, 1500, 8500);
  assert.ok(slow !== null && slow < 1.5);
  const gaze = extendedRows(
    'gaze-nystagmus',
    [drift],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    false,
  );
  assert.equal(gaze[0]?.unit, 'eye-region/s');
  assert.equal(gaze[0]?.flag, 'unscored');
  assert.equal(gaze.find((row) => row.id === 'beat')?.value, '—');
  const repeatedFastPhase = trace(
    Array.from({ length: 200 }, (_, index) => ({
      tMs: index * 10,
      x: 0.35 + (index % 40) * 0.002,
      y: 0.5,
    })),
  );
  const gazeWithBeats = extendedRows(
    'gaze-nystagmus',
    [repeatedFastPhase],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    false,
    [
      { tMs: 0, x: 0.5, y: 0.5, stripe: null },
      { tMs: 2000, x: 0.22, y: 0.5, stripe: null },
    ],
  );
  assert.equal(gazeWithBeats.find((row) => row.id === 'direction')?.value, 'left');
  assert.ok(Number(gazeWithBeats.find((row) => row.id === 'beat')?.value) > 0);

  assert.equal(oknAsymmetry(0.2, 0.1)?.toFixed(2), '0.33');
  assert.equal(oknAsymmetry(0.001, 0.001), null);
  assert.equal(oknAsymmetry(-0.2, 0.2), 0);
  assert.equal(oknAsymmetry(-0.2, 0.1)?.toFixed(2), '0.33');
  const npcSeries = Array.from({ length: 20 }, (_, index) => ({
    tMs: index * 20,
    gap: index >= 6 && index < 13 ? 0.3 : 0.2,
  }));
  assert.equal(npcBreak(npcSeries).breakMs, 120);
  assert.equal(npcBreak(npcSeries).recoveryMs, 260);
  const lostBreak = npcSeries.filter(({ tMs }) => tMs < 80 || tMs >= 200);
  assert.equal(npcBreak(lostBreak).breakMs, null);
  const lostRecovery = npcSeries.filter(({ tMs }) => tMs <= 200 || tMs >= 320);
  assert.equal(npcBreak(lostRecovery).breakMs, 120);
  assert.equal(npcBreak(lostRecovery).recoveryMs, null);
  assert.equal(npcBreak([npcSeries[0], ...npcSeries]).breakMs, null);
  assert.equal(parseNpcCm('0x10'), null);
  assert.equal(parseNpcCm('1e1'), null);
  const timedVertical = trace(
    Array.from({ length: 100 }, (_, index) => ({
      tMs: 850 + index * 10,
      x: 0.5,
      y: index < 35 ? 0.5 : 0.42,
    })),
  );
  const timedRows = extendedRows(
    'vertical-saccades',
    [timedVertical],
    'adult',
    { cm: null, breakMs: null, recoveryMs: null },
    false,
    [
      { tMs: 0, x: 0.5, y: 0.5, stripe: null },
      { tMs: 1000, x: 0.5, y: 0.22, stripe: null },
    ],
  );
  assert.equal(timedRows.find((row) => row.id === 'lat-v')?.value, '200');
  assert.equal(timedRows.find((row) => row.id === 'vel-v')?.unit, 'eye-region/s');
  assert.equal(timedRows.find((row) => row.id === 'acc-v')?.value, '—');

  const broke = npcBreak([
    { tMs: 0, gap: 0.2 },
    { tMs: 100, gap: 0.2 },
    { tMs: 200, gap: 0.21 },
    { tMs: 400, gap: 0.3 },
  ]);
  assert.equal(broke.breakMs, null);
  assert.equal(broke.recoveryMs, null);
  const gaps = separationSeries(
    trace([
      { tMs: 10, x: 0.2, y: 0.5 },
      { tMs: 200, x: 0.25, y: 0.5 },
    ]),
    trace(
      [
        { tMs: 20, x: 0.4, y: 0.5 },
        { tMs: 400, x: 0.5, y: 0.5 },
      ],
      'right',
    ),
  );
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.gap, 0.2);

  assert.equal(parseNpcCm(''), null);
  assert.equal(parseNpcCm('0'), 0);
  assert.equal(parseNpcCm('12,5'), 12.5);
  assert.equal(parseNpcCm('-1'), null);
  assert.equal(parseNpcCm('80'), null);
  assert.equal(positionAt('vertical-saccades', 0).y, 0.5);
  assert.equal(positionAt('vertical-saccades', 1000).y.toFixed(2), '0.22');
  assert.equal(positionAt('anti-saccade', 1000).x.toFixed(2), '0.15');
  assert.equal(positionAt('gaze-nystagmus', 2000).x, 0.22);
  assert.equal(positionAt('gaze-nystagmus', 4000).x, 0.78);
  assert.equal(positionAt('gaze-nystagmus', 6000).y, 0.22);
  assert.equal(positionAt('gaze-nystagmus', 8000).y, 0.78);
  assert.equal(positionAt('okn', 1000).stripe, 'left');
  assert.equal(positionAt('okn', 6000).stripe, 'right');
  assert.equal(
    extendedQuality([
      trace(Array.from({ length: 8 }, (_, index) => ({ tMs: index, x: 0.1, y: 0.1 }))),
    ]),
    'RECORDED',
  );
  assert.equal(extendedQuality([trace([{ tMs: 0, x: 0.1, y: 0.1 }])]), 'INVALID');
  assert.equal(meanOrNull([null, 2, 4]), 3);

  const recent = patient({
    id: 'recent',
    name: 'Nguyễn',
    externalId: 'A-1',
    deletedAt: new Date(now - 10 * DAY_MS).toISOString(),
  });
  const expired = patient({
    id: 'old',
    name: 'Cũ',
    deletedAt: new Date(now - 31 * DAY_MS).toISOString(),
  });
  const live = patient({ id: 'live', name: 'Trần', ownerUid: 'other' });
  assert.equal(isPurged(expired, now), true);
  assert.equal(isPurged(recent, now), false);
  assert.equal(daysLeft(recent, now), 20);
  assert.equal(purgePatients([recent, expired, live], now).length, 2);
  assert.equal(deletedPatients([recent, expired], now).length, 1);
  assert.equal(searchPatients([recent, live], 'nguy', now).length, 0);
  assert.equal(
    searchPatients([live, patient({ id: 'n', name: 'Nguyễn An' })], 'nguy', now)[0]?.id,
    'n',
  );
  assert.equal(
    searchPatients([patient({ id: 'id', name: 'An', externalId: 'ZX9' })], 'zx', now).length,
    1,
  );
  assert.equal(
    ownedPatients([live, patient({ id: 'mine', name: 'Mine' })], 'clinician', 'clinician-1').length,
    1,
  );
  assert.equal(visiblePatients([live, expired], 'admin', 'clinician-1', now).length, 1);

  const first = ensureProfile([], 'u1', 'a@clinic.org');
  assert.equal(first[0]?.role, 'admin');
  const second = ensureProfile(first, 'u2', 'b@clinic.org');
  assert.equal(second[1]?.role, 'clinician');
  assert.equal(ensureProfile(second, 'u1', 'a@clinic.org').length, 2);
  assert.equal(setRole(second, 'u1', 'clinician')[0]?.role, 'admin');
  assert.equal(setRole(second, 'u2', 'admin')[1]?.role, 'admin');

  assert.equal(patientFieldError({ name: ' ', birthDate: '1990-01-02' }, now), 'name');
  assert.equal(patientFieldError({ name: 'An', birthDate: '1990-02-31' }, now), 'birthDate');
  assert.equal(patientFieldError({ name: 'An', birthDate: '1990-01-02' }, now), null);
  assert.equal(qualityRank({ quality: 'RECORDED' }), 'yellow');
  assert.equal(qualityRank({ quality: 'INVALID' }), 'red');

  const html = reportHtml({
    profile: null,
    patient: patient({ id: 'p', name: '<b>Nguyễn</b>' }),
    session: {
      id: 's',
      patientId: 'p',
      ownerUid: 'clinician-1',
      testId: 'smooth-pursuit',
      createdAt: '2026-10-20T01:02:03.000Z',
      quality: 'GOOD_DATA',
      rows,
      trace: [
        trace([
          { tMs: 0, x: 0.2, y: 0.5 },
          { tMs: 100, x: 0.8, y: 0.5 },
        ]),
      ],
      clinicianNote: 'ổn',
      deviceModel: 'phone',
      durationMs: 10000,
      fps: 119.999,
      npcCm: null,
    },
    disclaimer: 'not a diagnosis',
  });
  assert.ok(html.includes('119.99 fps'));
  assert.ok(!html.includes('120 fps'));
  assert.ok(html.includes('&lt;b&gt;Nguyễn&lt;/b&gt;'));
  assert.ok(!html.includes('<b>Nguyễn'));
  assert.ok(html.includes('not a diagnosis'));
  assert.ok(html.includes('stroke="#087E8B"'));
  assert.ok(html.includes('Left eye') && !html.includes('Right eye'));
  assert.ok(brandPaths.every((item) => html.includes(item.d)));
  const signal = [
    { tMs: 0, x: 0.9, y: null },
    { tMs: 40, x: 0.7, y: null },
  ];
  const empty = trace([{ tMs: 0, x: null, y: null }]);
  const right = trace(signal, 'right');
  const left = trace(signal, 'left');
  assert.equal(nativeSignalChart([empty, right], 'x')?.lines.length, 1);
  assert.equal(nativeSignalChart([right, left], 'y'), null);
  const isolated = trace([signal[0], { tMs: 20, x: null, y: null }, signal[1]]);
  const invalidTime = trace([...signal, { tMs: NaN, x: 0.4, y: null }]);
  const splitTrace = trace([
    ...signal,
    { tMs: 80, x: null, y: null },
    { tMs: 120, x: 0.6, y: null },
    { tMs: 160, x: 0.3, y: null },
    { tMs: 800, x: 0.4, y: null },
    { tMs: 840, x: 0.1, y: null },
  ]);
  assert.equal(nativeSignalChart([isolated], 'x'), null);
  assert.equal(nativeSignalChart([left, left], 'x'), null);
  assert.equal(nativeSignalChart([invalidTime, right], 'x')?.duration, 40);
  const sparse = trace([signal[0], { ...signal[1], tMs: 1200 }]);
  assert.equal(nativeSignalChart([sparse], 'x'), null);
  assert.equal(nativeSignalChart([splitTrace], 'x')?.lines[0].parts.length, 3);
  const splitReport = reportHtml({
    profile: null,
    patient: null,
    lang: 'vi',
    disclaimer: '',
    session: { ...replaced[0], testId: 'smooth-pursuit', trace: [splitTrace] },
  });
  assert.equal(splitReport.match(/<path d="([^"]+)"/)?.[1].split('M').length, 4);
  for (const eyes of [
    [right],
    [left, right],
    [right, left],
    [empty, right],
    [empty],
    [invalidTime, right],
    [isolated, right],
  ]) {
    const page = reportHtml({
      profile: null,
      patient: null,
      lang: 'vi',
      disclaimer: '',
      session: { ...replaced[0], testId: 'smooth-pursuit', trace: eyes },
    });
    assert.ok(!/NaN|Infinity/.test(page));
    assert.equal(page.includes('Mắt trái'), eyes.includes(left));
    assert.equal(page.includes('Mắt phải'), eyes.includes(right));
    assert.equal(page.includes('stroke-dasharray="5 4"'), eyes.includes(right));
  }
  assert.ok(!html.includes('<img'));
  assert.equal(bytesToBase64(Uint8Array.from([0, 1, 2])), 'AAEC');
  assert.equal(logoMime('image/jpg', 'a.webp'), 'image/jpeg');
  assert.equal(logoMime('image/webp', 'a.png'), null);
  assert.equal(logoMime('', 'mark.png'), 'image/png');
  assert.equal(logoRejection(0, 'image/png'), 'empty');
  assert.equal(logoRejection(LOGO_MAX_BYTES + 1, 'image/jpeg'), 'size');
  assert.equal(logoRejection(32, 'image/png'), null);
  assert.equal(
    logoBytesMatch(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), 'image/png'),
    true,
  );
  assert.equal(logoBytesMatch(Uint8Array.from([0xff, 0xd8, 0xff]), 'image/jpeg'), true);
  assert.equal(logoBytesMatch(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), 'image/jpeg'), false);
  const logo = logoMarkup('data:image/png;base64,AAEC');
  const withLogo = reportHtml({
    profile: {
      uid: 'u',
      email: 'a@clinic.org',
      name: 'An',
      specialty: 'PT',
      workplace: 'Clinic',
      role: 'admin',
    },
    patient: null,
    session: {
      id: 's2',
      patientId: null,
      ownerUid: 'u',
      testId: 'smooth-pursuit',
      createdAt: '2026-10-20T01:02:03.000Z',
      quality: 'GOOD_DATA',
      rows: [],
      trace: [],
      clinicianNote: '',
      deviceModel: 'phone',
      durationMs: 10000,
      fps: 120,
      npcCm: null,
    },
    disclaimer: 'not a diagnosis',
    logoDataUri: 'data:image/png;base64,AAEC',
  });
  assert.ok(withLogo.includes(logo));
  assert.ok(!withLogo.includes(brandPaths[0].d));
  assert.equal(logoMarkup('data:image/svg+xml;base64,PHN2Zy8+'), '');
  assert.notEqual(t('vi', 'patients'), t('en', 'patients'));
  assert.ok(readingFor('en', 'red').includes('not a diagnosis'));
  assert.ok(t('vi', 'patientName').includes('bệnh'));

  console.log('clinic logic: PASS');
}

checks();

{
  const chart = {
    version: 1,
    profiles: [],
    patients: [patient({ id: 'demo', name: 'Sample' })],
    sessions: [],
    audit: [],
    settingsByUid: {},
  };
  assert.equal(parseVault(JSON.stringify(chart)).patients[0].id, 'demo');
  for (const patch of [
    { version: 2 },
    { sessions: null },
    { patients: {} },
    { patients: [chart.patients[0], chart.patients[0]] },
    { patients: [{ ...chart.patients[0], ownerUid: '' }] },
    { patients: [{ ...chart.patients[0], externalId: undefined }] },
    { patients: [{ ...chart.patients[0], deletedAt: 'unknown' }] },
    { profiles: [{ uid: 'a', role: 'owner', email: 'example@example.org' }] },
    { sessions: [{ id: 'test', testId: 'npc' }] },
    { audit: [null] },
    { settingsByUid: [] },
    { profiles: undefined },
  ]) {
    assert.throws(() => parseVault(JSON.stringify({ ...chart, ...patch })));
  }
  assert.ok(t('en', 'normLegend').includes('experimental'));
  assert.ok(t('vi', 'normLegend').includes('thử nghiệm'));
}
