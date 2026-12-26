import { hasMetricValue } from './reportValues';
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

/** A manual NPC distance is re-entered after a successful recording. */
export function keepPrevious(previous: ExamSession | undefined, attempt: ExamSession): boolean {
  if (!previous || previous.testId !== attempt.testId || previous.issue === 'skipped') return false;
  const measured = (entry: ExamSession) =>
    entry.rows.some((row) => row.id !== 'npc' && hasMetricValue(row));
  return (
    attempt.issue === 'skipped' ||
    (previous.quality !== 'INVALID' && attempt.quality === 'INVALID') ||
    (measured(previous) && !measured(attempt))
  );
}

export function sameSlot(a: ExamSession, b: ExamSession) {
  return !!a.batteryId && a.batteryId === b.batteryId && a.testId === b.testId;
}

/** Validate again inside the write transaction. A stale confirmation cannot replace a new note. */
export function mergeRecordedSessions(
  saved: readonly ExamSession[],
  attempts: readonly ExamSession[],
  approved: readonly ExamSession[] = [],
): ExamSession[] {
  const merged = [...saved];
  for (const attempt of attempts) {
    const hits = merged.filter((item) => item.id === attempt.id || sameSlot(item, attempt));
    if (hits.length > 1) throw Error('Ambiguous saved test slot');
    const old = hits[0];
    if (!old) {
      merged.push(attempt);
      continue;
    }
    if (
      old.patientId !== attempt.patientId ||
      old.ownerUid !== attempt.ownerUid ||
      old.batteryId !== attempt.batteryId ||
      old.testId !== attempt.testId
    )
      throw Error('Test identity changed');
    if (old.id === attempt.id) continue;
    if (keepPrevious(old, attempt)) throw Error('Earlier recording protected');
    if (
      old.issue !== 'skipped' &&
      !approved.some(
        (entry) =>
          entry.id === old.id &&
          entry.clinicianNote === old.clinicianNote &&
          entry.ownerUid === old.ownerUid &&
          entry.patientId === old.patientId &&
          sameSlot(entry, old),
      )
    )
      throw Error('Replacement not confirmed');
    merged[merged.indexOf(old)] = attempt;
  }
  return merged;
}
