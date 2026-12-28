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
  return (
    !a.trial && !b.trial && !!a.batteryId && a.batteryId === b.batteryId && a.testId === b.testId
  );
}

function isTrialSet(items: readonly ExamSession[]) {
  const first = items[0];
  return (
    items.length > 1 &&
    !!first.batteryId &&
    items.every(
      (item) =>
        item.trial === 'android-v1' &&
        item.testId !== 'npc' &&
        item.batteryId === first.batteryId &&
        item.patientId === first.patientId &&
        item.ownerUid === first.ownerUid,
    ) &&
    new Set(items.map((s) => s.testId)).size === items.length &&
    new Set(items.map((s) => s.id)).size === items.length
  );
}

/** Resolve exactly the saved set, never the newest member of each slot. */
export function savedTrialSet(
  sessions: readonly ExamSession[],
  selected?: ExamSession,
): ExamSession[] {
  const ids = selected?.trialSetIds;
  if (!selected || !Array.isArray(ids) || !ids.includes(selected.id)) return [];
  const byId = new Map(sessions.map((item) => [item.id, item]));
  const items = ids.flatMap((id) => byId.get(id) ?? []);
  if (items.length !== ids.length || !isTrialSet(items)) return [];
  return items;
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
      old.trial !== attempt.trial ||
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
  if (attempts.length > 1 && attempts.some((item) => item.trial === 'android-v1')) {
    if (!isTrialSet(attempts)) throw Error('Invalid trial set');
    const ids = attempts.map((item) => item.id);
    return merged.map((item) =>
      ids.includes(item.id) && !item.trialSetIds ? { ...item, trialSetIds: ids } : item,
    );
  }
  return merged;
}
