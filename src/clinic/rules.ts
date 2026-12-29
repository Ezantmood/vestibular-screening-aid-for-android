import type { EyeTestResult } from '../tests/metrics/types';
import {
  DAY_MS,
  SOFT_DELETE_MS,
  type ClinicProfile,
  type ClinicTestId,
  type EyeTrace,
  type ExamSession,
  type Flag,
  type MetricRow,
  type NormGroup,
  type Patient,
  type Role,
  type TracePoint,
} from './types';

/**
 * Screening bands for comparable units only. They are not a diagnosis and they
 * are not a deg/s normative table. Pursuit gain and saccade accuracy are ratios.
 * Latency is milliseconds. Viewport velocity is never compared with deg/s ranges.
 */
const BANDS: Record<
  NormGroup,
  {
    gainGreen: number;
    gainYellow: number;
    latencyGreen: number;
    latencyYellow: number;
    accuracyIn: number;
    accuracyEdge: number;
    errorGreen: number;
    errorYellow: number;
    asymGreen: number;
    asymYellow: number;
  }
> = {
  adult: {
    gainGreen: 0.8,
    gainYellow: 0.6,
    latencyGreen: 300,
    latencyYellow: 400,
    accuracyIn: 0.15,
    accuracyEdge: 0.25,
    errorGreen: 0.3,
    errorYellow: 0.5,
    asymGreen: 0.25,
    asymYellow: 0.5,
  },
  'older-adult': {
    gainGreen: 0.7,
    gainYellow: 0.5,
    latencyGreen: 350,
    latencyYellow: 450,
    accuracyIn: 0.2,
    accuracyEdge: 0.3,
    errorGreen: 0.4,
    errorYellow: 0.6,
    asymGreen: 0.3,
    asymYellow: 0.55,
  },
};

export function flagAtLeast(value: number | null, green: number, yellow: number): Flag {
  if (value === null || !Number.isFinite(value)) return 'unscored';
  if (value >= green) return 'green';
  if (value >= yellow) return 'yellow';
  return 'red';
}

export function flagAtMost(value: number | null, green: number, yellow: number): Flag {
  if (value === null || !Number.isFinite(value)) return 'unscored';
  if (value <= green) return 'green';
  if (value <= yellow) return 'yellow';
  return 'red';
}

export function flagRatio(value: number | null, inside: number, edge: number): Flag {
  if (value === null || !Number.isFinite(value)) return 'unscored';
  const delta = Math.abs(value - 1);
  if (delta <= inside) return 'green';
  if (delta <= edge) return 'yellow';
  return 'red';
}

export function worstFlag(flags: Flag[]): Flag {
  if (flags.includes('red')) return 'red';
  if (flags.includes('yellow')) return 'yellow';
  if (flags.includes('green')) return 'green';
  return 'unscored';
}

// Display only. A calibrated coordinate round trip can put the same decimal
// midpoint a few machine units either side of the tie (e.g. 0.945). Stabilise
// that last arithmetic noise, then round halves away from zero. Quality and
// reference thresholds always use the original unrounded measurements.
export function formatMetric(value: number | null, digits = 2) {
  if (value === null || !Number.isFinite(value)) return '—';
  const factor = 10 ** digits;
  const scaled = Number((Math.abs(value) * factor).toPrecision(14));
  return ((Math.sign(value) * Math.round(scaled)) / factor).toFixed(digits);
}
const num = formatMetric;

function row(id: string, label: string, value: string, unit: string, flag: Flag): MetricRow {
  return { id, label, value, unit, flag };
}

// Relative observations do not locate gaze on the display. Some older
// reports retain a blank placeholder for accuracy or gain.
export function metricFitsMapping(row: MetricRow, mapped: boolean) {
  if (!row || typeof row.id !== 'string') return false;
  if (row.value === '—') return true;
  if (mapped)
    return !row.id.startsWith('relative-') && !['eye-width/s', 'eye-region/s'].includes(row.unit);
  return (
    row.unit !== 'viewport/s' &&
    row.id !== 'acc-v' &&
    row.id !== 'okn-gain' &&
    !/^(gain|catch|lat|acc|vel)-(left|right)$/.test(row.id)
  );
}

export function rowsFromEyeTest(result: EyeTestResult, group: NormGroup): MetricRow[] {
  const band = BANDS[group];
  const rows: MetricRow[] = [];
  for (const eye of result.pursuit) {
    rows.push(
      row(
        `gain-${eye.eyeSide}`,
        `Pursuit gain (${eye.eyeSide})`,
        num(eye.pursuitGain),
        'ratio',
        flagAtLeast(eye.pursuitGain, band.gainGreen, band.gainYellow),
      ),
    );
    rows.push(
      row(
        `catch-${eye.eyeSide}`,
        `Catch-up candidates (${eye.eyeSide})`,
        eye.catchUpCandidateCount === null ? '—' : String(eye.catchUpCandidateCount),
        'count',
        'unscored',
      ),
    );
  }
  for (const eye of result.saccades) {
    rows.push(
      row(
        `lat-${eye.eyeSide}`,
        `${eye.medianLatencyMs == null && eye.medianEstimatedLatencyMs != null ? 'Estimated latency' : 'Latency'} (${eye.eyeSide})`,
        num(eye.medianLatencyMs ?? eye.medianEstimatedLatencyMs ?? null, 0),
        'ms',
        flagAtMost(eye.medianLatencyMs, band.latencyGreen, band.latencyYellow),
      ),
    );
    rows.push(
      row(
        `acc-${eye.eyeSide}`,
        `Accuracy (${eye.eyeSide})`,
        num(eye.medianAccuracy),
        'ratio',
        flagRatio(eye.medianAccuracy, band.accuracyIn, band.accuracyEdge),
      ),
    );
    rows.push(
      row(
        `vel-${eye.eyeSide}`,
        `Peak velocity (${eye.eyeSide})`,
        num(eye.medianPeakVelocityPerSecond),
        'viewport/s',
        'unscored',
      ),
    );
  }
  return rows;
}

export function downsample<T>(items: readonly T[], maxPoints: number): T[] {
  if (maxPoints < 2 || items.length <= maxPoints) return [...items];
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const index = Math.round((i * (items.length - 1)) / (maxPoints - 1));
    const item = items[index];
    if (item !== undefined) out.push(item);
  }
  return out;
}

export function traceFromSamples(
  eyeSide: 'left' | 'right',
  samples: readonly { tMs: number; x: number | null; y: number | null }[],
  maxPoints = 80,
): EyeTrace {
  const points = downsample(samples, maxPoints);
  // A reduced chart must not draw through a blink or a long missing interval.
  // Keep full-resolution analysis inputs unchanged.
  if (points.length === samples.length) return { eyeSide, points };
  let previous = 0;
  for (let i = 1; i < points.length; i++) {
    const end = Math.round((i * (samples.length - 1)) / (points.length - 1));
    for (let j = previous + 1; j <= end; j++) {
      const current = samples[j];
      if (current.x === null || current.y === null || current.tMs - samples[j - 1].tMs > 150) {
        points[i] = { tMs: points[i].tMs, x: null, y: null };
        break;
      }
    }
    previous = end;
  }
  return { eyeSide, points };
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
    : (sorted[mid] ?? null);
}

function series(trace: EyeTrace, axis: 'x' | 'y'): TracePoint[] {
  return trace.points.filter((point) => point[axis] !== null);
}

export function stepAccuracy(
  trace: EyeTrace,
  axis: 'x' | 'y',
  steps: readonly { tMs: number; from: number; to: number }[],
): { accuracy: number | null; counted: number } {
  const points = series(trace, axis);
  const ratios: number[] = [];
  for (const step of steps) {
    const before = points.filter((point) => point.tMs >= step.tMs - 200 && point.tMs < step.tMs);
    const after = points.filter(
      (point) => point.tMs >= step.tMs + 120 && point.tMs <= step.tMs + 500,
    );
    const base = median(before.map((point) => point[axis] as number));
    const next = median(after.map((point) => point[axis] as number));
    const target = step.to - step.from;
    if (base === null || next === null || Math.abs(target) < 0.02) continue;
    ratios.push((next - base) / target);
  }
  return { accuracy: median(ratios), counted: ratios.length };
}

export function antiSaccadeScore(
  trace: EyeTrace,
  steps: readonly { tMs: number; from: number; to: number }[],
): { errorRate: number | null; trials: number; correct: number } {
  const points = series(trace, 'x');
  let trials = 0;
  let correct = 0;
  for (const step of steps) {
    const direction = Math.sign(step.to - step.from);
    if (direction === 0) continue;
    const basePoints = points.filter(
      (point) => point.tMs >= step.tMs - 200 && point.tMs < step.tMs,
    );
    const base = median(basePoints.map((point) => point.x as number));
    if (base === null) continue;
    const moved = points.find(
      (point) =>
        point.tMs >= step.tMs &&
        point.tMs <= step.tMs + 700 &&
        Math.abs((point.x as number) - base) >= 0.06,
    );
    if (!moved) continue;
    trials += 1;
    if (Math.sign((moved.x as number) - base) === -direction) correct += 1;
  }
  return { errorRate: trials === 0 ? null : (trials - correct) / trials, trials, correct };
}

export function signedPhaseVelocity(
  trace: EyeTrace,
  holdStartMs: number,
  holdEndMs: number,
  axis: 'x' | 'y' = 'x',
  minimumSupportMs = 0,
): number | null {
  const points = trace.points.filter((point) => point.tMs >= holdStartMs && point.tMs <= holdEndMs);
  const velocities: number[] = [];
  let continuousMs = 0;
  let bestMs = 0;
  for (let i = 1; i < points.length; i += 1) {
    const previous = points[i - 1];
    const current = points[i];
    if (!previous || !current || previous[axis] === null || current[axis] === null) {
      continuousMs = 0;
      continue;
    }
    const dt = (current.tMs - previous.tMs) / 1000;
    if (dt <= 0 || dt > (minimumSupportMs > 0 ? 0.045 : 0.08)) {
      continuousMs = 0;
      continue;
    }
    const velocity = (current[axis] - previous[axis]) / dt;
    continuousMs += dt * 1000;
    bestMs = Math.max(bestMs, continuousMs);
    if (Math.abs(velocity) <= 1.5) velocities.push(velocity);
  }
  return bestMs >= minimumSupportMs ? median(velocities) : null;
}

export function slowPhaseVelocity(
  trace: EyeTrace,
  holdStartMs: number,
  holdEndMs: number,
): number | null {
  const value = signedPhaseVelocity(trace, holdStartMs, holdEndMs);
  return value === null ? null : Math.abs(value);
}

export function separationSeries(left: EyeTrace, right: EyeTrace): { tMs: number; gap: number }[] {
  const out: { tMs: number; gap: number }[] = [];
  let rightIndex = 0;
  for (const point of left.points) {
    if (point.x === null) continue;
    while (
      rightIndex + 1 < right.points.length &&
      Math.abs(right.points[rightIndex + 1].tMs - point.tMs) <=
        Math.abs(right.points[rightIndex].tMs - point.tMs)
    )
      rightIndex++;
    const other = right.points[rightIndex];
    if (!other || other.x === null || Math.abs(other.tMs - point.tMs) > 12) continue;
    out.push({ tMs: point.tMs, gap: Math.abs(other.x - point.x) });
  }
  return out;
}

export function oknAsymmetry(
  leftVelocity: number | null,
  rightVelocity: number | null,
): number | null {
  if (leftVelocity === null || rightVelocity === null) return null;
  const denom = Math.abs(leftVelocity) + Math.abs(rightVelocity);
  if (denom < 0.02) return null;
  return (Math.abs(leftVelocity) - Math.abs(rightVelocity)) / denom;
}

export function npcBreak(separation: readonly { tMs: number; gap: number }[]): {
  breakMs: number | null;
  recoveryMs: number | null;
} {
  const invalid = (i: number) => {
    const sample = separation[i],
      last = separation[i - 1];
    return (
      !Number.isFinite(sample.tMs) ||
      !Number.isFinite(sample.gap) ||
      sample.tMs < 0 ||
      sample.gap < 0 ||
      (i > 0 && (sample.tMs <= last.tMs || sample.tMs - last.tMs > 110))
    );
  };
  if (separation.length < 4 || invalid(0) || invalid(1) || invalid(2))
    return { breakMs: null, recoveryMs: null };
  let baseline = median(separation.slice(0, 3).map((sample) => sample.gap))!;
  let breakCandidate: number | null = null;
  let recoveryCandidate: number | null = null;
  let breakMs: number | null = null;
  for (let i = 3; i < separation.length; i++) {
    // The first transition might have occurred during an unobserved interval.
    // Never stamp that event at the time tracking resumed.
    if (invalid(i)) return { breakMs, recoveryMs: null };
    const sample = separation[i];
    if (breakMs === null) {
      if (sample.gap > baseline + 0.04) {
        breakCandidate ??= sample.tMs;
        if (sample.tMs - breakCandidate >= 45) breakMs = breakCandidate;
      } else {
        breakCandidate = null;
        baseline = Math.min(baseline, 0.85 * baseline + 0.15 * sample.gap);
      }
    } else if (sample.gap < baseline + 0.02) {
      recoveryCandidate ??= sample.tMs;
      if (sample.tMs - recoveryCandidate >= 45) return { breakMs, recoveryMs: recoveryCandidate };
    } else {
      recoveryCandidate = null;
    }
  }
  return { breakMs, recoveryMs: null };
}

export function protocolRows(
  testId: ClinicTestId,
  group: NormGroup,
  input: {
    accuracy?: number | null;
    errorRate?: number | null;
    slowVelocity?: number | null;
    asymmetry?: number | null;
    npcCm?: number | null;
    breakMs?: number | null;
    recoveryMs?: number | null;
    latency?: number | null;
    peak?: number | null;
    correctionLatency?: number | null;
    oknGain?: number | null;
    beatHz?: number | null;
    velocityUnit?: string;
    direction?: string;
  },
): MetricRow[] {
  const band = BANDS[group];
  if (testId === 'vertical-saccades') {
    return [
      row(
        'acc-v',
        'Vertical accuracy',
        num(input.accuracy ?? null),
        'ratio',
        flagRatio(input.accuracy ?? null, band.accuracyIn, band.accuracyEdge),
      ),
      row('lat-v', 'Estimated latency', num(input.latency ?? null, 0), 'ms', 'unscored'),
      row(
        'vel-v',
        'Peak velocity',
        num(input.peak ?? null),
        input.velocityUnit ?? 'viewport/s',
        'unscored',
      ),
    ];
  }
  if (testId === 'anti-saccade') {
    return [
      row(
        'err',
        'Error rate',
        num(input.errorRate ?? null),
        'ratio',
        flagAtMost(input.errorRate ?? null, band.errorGreen, band.errorYellow),
      ),
      row(
        'correct',
        'Correct responses',
        num(input.errorRate == null ? null : 100 * (1 - input.errorRate), 0),
        '%',
        'unscored',
      ),
      row('lat-anti', 'Estimated latency', num(input.latency ?? null, 0), 'ms', 'unscored'),
      row(
        'correction',
        'Estimated correction latency',
        num(input.correctionLatency ?? null, 0),
        'ms',
        'unscored',
      ),
    ];
  }
  if (testId === 'gaze-nystagmus') {
    return [
      row(
        'spv',
        'Slow-phase velocity',
        num(input.slowVelocity ?? null),
        input.velocityUnit ?? 'viewport/s',
        'unscored',
      ),
      row('beat', 'Beat frequency', num(input.beatHz ?? null), 'Hz', 'unscored'),
      row('direction', 'Fast phase direction', input.direction ?? '—', '', 'unscored'),
    ];
  }
  if (testId === 'okn') {
    return [
      row(
        'asym',
        'OKN asymmetry',
        num(input.asymmetry ?? null),
        'ratio',
        flagAtMost(
          input.asymmetry === null || input.asymmetry === undefined
            ? null
            : Math.abs(input.asymmetry),
          band.asymGreen,
          band.asymYellow,
        ),
      ),
      row(
        'okn-velocity',
        'OKN velocity',
        num(input.slowVelocity ?? null),
        input.velocityUnit ?? 'eye-region/s',
        'unscored',
      ),
      row('okn-gain', 'OKN gain', num(input.oknGain ?? null), 'ratio', 'unscored'),
    ];
  }
  if (testId === 'npc') {
    return [
      row('npc', 'NPC distance', num(input.npcCm ?? null, 1), 'cm', 'unscored'),
      row('break', 'Break', num(input.breakMs ?? null, 0), 'ms', 'unscored'),
      row('recovery', 'Recovery', num(input.recoveryMs ?? null, 0), 'ms', 'unscored'),
    ];
  }
  return [];
}

export function searchPatients(
  patients: readonly Patient[],
  query: string,
  nowMs: number,
): Patient[] {
  const needle = query.trim().toLowerCase();
  return patients
    .filter((patient) => !isPurged(patient, nowMs))
    .filter((patient) => patient.deletedAt === null)
    .filter((patient) => {
      if (!needle) return true;
      return (
        patient.name.toLowerCase().includes(needle) ||
        patient.externalId.toLowerCase().includes(needle)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function visiblePatients(
  patients: readonly Patient[],
  role: Role,
  uid: string,
  nowMs: number,
): Patient[] {
  const owned =
    role === 'admin' ? patients : patients.filter((patient) => patient.ownerUid === uid);
  return searchPatients(owned, '', nowMs);
}

export function isPurged(patient: Patient, nowMs: number): boolean {
  if (patient.deletedAt === null) return false;
  const deleted = Date.parse(patient.deletedAt);
  return Number.isFinite(deleted) && nowMs - deleted >= SOFT_DELETE_MS;
}

export function purgePatients(patients: readonly Patient[], nowMs: number): Patient[] {
  return patients.filter((patient) => !isPurged(patient, nowMs));
}

export function deletedPatients(patients: readonly Patient[], nowMs: number): Patient[] {
  return patients.filter((patient) => patient.deletedAt !== null && !isPurged(patient, nowMs));
}

export function daysLeft(patient: Patient, nowMs: number): number {
  if (patient.deletedAt === null) return 30;
  const deleted = Date.parse(patient.deletedAt);
  return Math.max(0, Math.ceil((SOFT_DELETE_MS - (nowMs - deleted)) / DAY_MS));
}

export function ensureProfile(
  profiles: readonly ClinicProfile[],
  uid: string,
  email: string,
): ClinicProfile[] {
  if (profiles.some((profile) => profile.uid === uid)) return [...profiles];
  const role: Role = profiles.some((profile) => profile.role === 'admin') ? 'clinician' : 'admin';
  return [...profiles, { uid, email, name: '', specialty: '', workplace: '', role }];
}

export function sessionsFor(
  sessions: readonly ExamSession[],
  patientId: string | null,
): ExamSession[] {
  return sessions
    .filter((session) => session.patientId === patientId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function primaryNumber(session: ExamSession): number | null {
  const raw = session.rows[0]?.value;
  if (!raw || raw === '—') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function qualityRank(session: Pick<ExamSession, 'quality'>): Flag {
  if (session.quality === 'GOOD_DATA') return 'green';
  if (session.quality === 'POOR_DATA' || session.quality === 'RECORDED') return 'yellow';
  return 'red';
}

export function meanOrNull(values: readonly (number | null | undefined)[]): number | null {
  const finite = values.filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value),
  );
  if (finite.length === 0) return null;
  return finite.reduce((sum, value) => sum + value, 0) / finite.length;
}

export function ownedPatients(patients: readonly Patient[], role: Role, uid: string): Patient[] {
  return role === 'admin' ? [...patients] : patients.filter((patient) => patient.ownerUid === uid);
}

export function visibleSessions(
  sessions: readonly ExamSession[],
  role: Role,
  uid: string,
): ExamSession[] {
  const rows = sessions.filter(
    (session) =>
      session.ownerUid === uid ||
      (role === 'admin' && (!session.trial || session.patientId !== null)),
  );
  return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function patientFieldError(
  input: { name: string; birthDate: string },
  nowMs: number,
): 'name' | 'birthDate' | null {
  if (!input.name.trim()) return 'name';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.birthDate.trim());
  if (!match) return 'birthDate';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return 'birthDate';
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    utc > nowMs
  ) {
    return 'birthDate';
  }
  return null;
}

export function setRole(
  profiles: readonly ClinicProfile[],
  uid: string,
  role: Role,
): ClinicProfile[] {
  const admins = profiles.filter((profile) => profile.role === 'admin').length;
  return profiles.map((profile) => {
    if (profile.uid !== uid) return profile;
    if (profile.role === 'admin' && role === 'clinician' && admins <= 1) return profile;
    return { ...profile, role };
  });
}

export function newId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `id-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export const TEST_ORDER: ClinicTestId[] = [
  'smooth-pursuit',
  'horizontal-saccades',
  'vertical-saccades',
  'anti-saccade',
  'gaze-nystagmus',
  'okn',
  'npc',
];
