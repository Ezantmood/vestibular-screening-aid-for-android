import type { ClinicTestId, ExamSession } from './types';

export type BatteryOutcomes = Partial<Record<ClinicTestId, ExamSession>>;

/** One slot per planned test. Replacing one attempt preserves the other slots. */
export function orderedBattery(
  tests: readonly ClinicTestId[],
  outcomes: BatteryOutcomes,
  skipped: (testId: ClinicTestId) => ExamSession,
): ExamSession[] {
  return tests.map((testId) => outcomes[testId] ?? skipped(testId));
}
