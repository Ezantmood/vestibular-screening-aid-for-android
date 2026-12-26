import { analyseMappedTrial, stimulusAt, type Trial, type Assessment } from './assessment';
import { RECORD_MS } from './protocols';
import type { ExamSession, EyeTrace, NormGroup } from './types';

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

// Fixed clocks make these cases reproducible across platforms. No frame in the
// sample stream came from a camera, and no displayed FPS is inferred from it.
export function simulateTrial(
  testId: 'smooth-pursuit',
  scenario: Scenario,
  group: NormGroup = 'adult',
): SimulationResult {
  const display = Array.from({ length: 600 }, (_, i) => {
    const tMs = Math.round((i * 1e6) / 60) / 1000;
    const { x, y, stripe } = stimulusAt(testId, tMs);
    return { tMs, x, y, stripe };
  });
  const eyes: EyeTrace[] = (['left', 'right'] as const).map((eyeSide) => ({
    eyeSide,
    points: Array.from({ length: 1200 }, (_, index) => {
      const tMs = Math.round((index * 1e6) / 120) / 1000;
      if (!sampleSignalAvailable(scenario, tMs)) return { tMs, x: null, y: null };
      const left = eyeSide === 'left';
      const target = stimulusAt(testId, tMs - (left ? 75 : 105));
      return { tMs, x: 0.5 + (target.x - 0.5) * (left ? 0.96 : 0.88), y: 0.5 };
    }),
  }));
  const trial: Trial = { testId, source: 'simulation', display, eyes, group, width: 360, cm: null };
  const data = analyseMappedTrial({ ...trial, testId }, 'synthetic-viewport');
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
    npcCm: null,
    normGroup: group,
    clinicianNote: '',
  };
}
