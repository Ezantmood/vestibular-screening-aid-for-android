import {
  analyseMappedTrial,
  coreTest,
  stimulusAt,
  type Trial,
  type Assessment,
  type DisplaySample,
} from './assessment';
import { extendedRows, RECORD_MS } from './protocols';
import { summarizeEyeSignal } from './trace';
import type { ExamSession, EyeTrace, NormGroup, ClinicTestId } from './types';

export type Scenario = 'complete' | 'gap' | 'lost';
export type SimulationResult = ExamSession &
  Pick<Assessment, 'display' | 'signal'> & {
    source: 'simulation';
    scenario: Scenario;
    fps: null;
    patientId: null;
    ownerUid: 'simulation';
  };

export function sampleSignalAvailable(scenario: Scenario, tMs: number) {
  return scenario !== 'lost' && (scenario !== 'gap' || tMs < 3700 || tMs >= 5600);
}

function transition(elapsed: number, start: number, duration: number) {
  return Math.min(1, Math.max(0, (elapsed - start) / duration));
}
export function syntheticEye(testId: ClinicTestId, tMs: number, left: boolean) {
  const phase = tMs % 1000;
  const difference = left ? 0 : 16;
  const previous = stimulusAt(testId, tMs - phase - 1);
  const target = stimulusAt(testId, tMs);
  if (testId === 'smooth-pursuit') {
    const dot = stimulusAt(testId, tMs - (left ? 75 : 105));
    return { x: 0.5 + (dot.x - 0.5) * (left ? 0.96 : 0.88), y: 0.5 };
  }
  if (testId === 'horizontal-saccades' || testId === 'vertical-saccades') {
    const k = transition(phase, 190 + difference, 50);
    const gain = left ? 0.985 : 0.945;
    return {
      x: 0.5 + (previous.x + (target.x - previous.x) * k - 0.5) * gain,
      y: 0.5 + (previous.y + (target.y - previous.y) * k - 0.5) * gain,
    };
  }
  if (testId === 'anti-saccade') {
    const wrong = Math.floor(tMs / 1000) === 3;
    const start = 1 - previous.x;
    const attempt = wrong ? start + 0.09 * Math.sign(target.x - previous.x) : 1 - target.x;
    const x =
      start +
      (attempt - start) * transition(phase, 190 + difference, 55) +
      (1 - target.x - attempt) * transition(phase, 348 + difference, 55);
    return { x: 0.5 + (x - 0.5) * (left ? 0.98 : 0.92), y: 0.5 };
  }
  if (testId === 'gaze-nystagmus') {
    const hold = stimulusAt(testId, tMs - 125 - difference);
    const drift = (((tMs + difference) % 500) / 500 - 0.5) * (left ? 0.058 : 0.052);
    return { x: hold.x + (hold.y === 0.5 ? drift : 0), y: hold.y + (hold.y !== 0.5 ? drift : 0) };
  }
  if (testId === 'okn') {
    const saw = ((tMs + difference) % 625) / 1000 - 0.3125;
    return { x: 0.5 + saw * (tMs < 5000 ? -0.156 : 0.135) * (left ? 1 : 0.96), y: 0.5 };
  }
  const gap = 0.016 + 0.097 * transition(tMs, 4100, 100) - 0.097 * transition(tMs, 7250, 100);
  return { x: 0.5 + ((left ? -1 : 1) * gap) / 2, y: 0.5 };
}

// Keep transitions only for the five holds, step protocols and OKN direction.
// Pursuit and horizontal saccades use the full presentation clock for Android.
export function changesOnly(frames: DisplaySample[]) {
  return frames.filter((frame, i) => {
    const prev = frames[i - 1];
    return !prev || prev.x !== frame.x || prev.y !== frame.y || prev.stripe !== frame.stripe;
  });
}

// These are mathematical fixtures, not recordings or normative examples.
// The virtual viewport is fixed so that OKN reference results are reproducible.
export function simulateTrial(
  testId: ClinicTestId,
  scenario: Scenario,
  group: NormGroup = 'adult',
  cm: number | null = null,
): SimulationResult {
  if (cm !== null && (!Number.isFinite(cm) || cm < 0 || cm > 40 || testId !== 'npc'))
    throw new Error('Invalid example ruler value');
  const display = Array.from({ length: (RECORD_MS * 60) / 1000 }, (_, i) => {
    const tMs = Math.round((i * 1e6) / 60) / 1000;
    const { x, y, stripe } = stimulusAt(testId, tMs);
    return { tMs, x, y, stripe };
  });
  const eyes: EyeTrace[] = (['left', 'right'] as const).map((eyeSide) => ({
    eyeSide,
    points: Array.from({ length: (RECORD_MS * 120) / 1000 }, (_, index) => {
      const tMs = Math.round((index * 1e6) / 120) / 1000;
      if (!sampleSignalAvailable(scenario, tMs)) return { tMs, x: null, y: null };
      return { tMs, ...syntheticEye(testId, tMs, eyeSide === 'left') };
    }),
  }));
  const npcCm = scenario === 'lost' ? null : cm;
  const trial: Trial = {
    testId,
    source: 'simulation',
    display,
    eyes,
    group,
    width: 360,
    cm: npcCm,
  };
  const signal = summarizeEyeSignal(eyes);
  const data: Assessment = coreTest(testId)
    ? analyseMappedTrial({ ...trial, testId }, 'synthetic-viewport')
    : {
        source: 'simulation',
        display,
        signal,
        trace: eyes,
        quality: !signal.observedFrames ? 'INVALID' : scenario === 'gap' ? 'POOR_DATA' : 'RECORDED',
        rows: !signal.observedFrames
          ? []
          : extendedRows(
              testId,
              eyes,
              group,
              { cm: npcCm, breakMs: null, recoveryMs: null },
              true,
              changesOnly(display),
              trial.width,
            ),
      };
  return {
    ...data,
    testId,
    scenario,
    id: 'sample-' + testId,
    ownerUid: 'simulation',
    patientId: null,
    source: 'simulation',
    createdAt: new Date().toISOString(),
    durationMs: RECORD_MS,
    fps: null,
    deviceModel: 'Simulation',
    npcCm,
    normGroup: group,
    clinicianNote: '',
  };
}

export function replaceTrial(
  previous: SimulationResult[],
  plan: ClinicTestId[],
  attempt: SimulationResult,
) {
  if (!plan.includes(attempt.testId) || attempt.source !== 'simulation')
    throw new Error('Trial outside the current set');
  const slots = new Map(previous.map((run) => [run.testId, run]));
  slots.set(attempt.testId, attempt);
  return plan.flatMap((id) => slots.get(id) ?? []);
}
