import { BATTERY, type VaultData } from './types';

function isRecord(item: unknown): item is Record<string, unknown> {
  return Boolean(item) && typeof item === 'object' && !Array.isArray(item);
}

function identified(
  items: unknown,
  key: string,
  accepts: (item: Record<string, unknown>) => boolean,
) {
  const seen = new Set<string>();
  return (
    Array.isArray(items) &&
    items.every((item: unknown) => {
      if (!isRecord(item)) return false;
      const id = item[key];
      if (typeof id !== 'string' || !id.trim() || seen.has(id)) return false;
      seen.add(id);
      return accepts(item);
    })
  );
}

function owned(item: Record<string, unknown>) {
  return typeof item.ownerUid === 'string' && item.ownerUid.trim().length > 0;
}

// Refuse to overwrite an unreadable collection or ambiguous record identities.
// Older v1 charts can legitimately omit optional metrics and setup metadata.
export function parseVault(json: string): VaultData {
  const record: unknown = JSON.parse(json);
  if (
    !isRecord(record) ||
    record.version !== 1 ||
    !identified(
      record.profiles,
      'uid',
      (item) =>
        typeof item.email === 'string' && (item.role === 'admin' || item.role === 'clinician'),
    ) ||
    !identified(
      record.patients,
      'id',
      (item) =>
        owned(item) &&
        ['name', 'birthDate', 'externalId', 'sex', 'notes', 'createdAt', 'updatedAt'].every(
          (key) => typeof item[key] === 'string',
        ) &&
        (item.deletedAt === null ||
          (typeof item.deletedAt === 'string' && Number.isFinite(Date.parse(item.deletedAt)))),
    ) ||
    !identified(
      record.sessions,
      'id',
      (item) =>
        owned(item) &&
        (item.trial === undefined || item.trial === 'android-v1' || item.trial === 'web-v1') &&
        (item.patientId === null ||
          (typeof item.patientId === 'string' && item.patientId.length > 0)) &&
        [...BATTERY, 'npc'].some((id) => id === item.testId) &&
        typeof item.createdAt === 'string' &&
        Array.isArray(item.rows) &&
        item.rows.every(isRecord) &&
        Array.isArray(item.trace) &&
        item.trace.every(
          (eye: unknown) =>
            isRecord(eye) &&
            Array.isArray(eye.points) &&
            (eye.eyeSide === 'left' || eye.eyeSide === 'right'),
        ),
    ) ||
    !Array.isArray(record.audit) ||
    !record.audit.every(isRecord) ||
    !isRecord(record.settingsByUid) ||
    !Object.values(record.settingsByUid).every(isRecord)
  )
    throw new Error('Unsupported or incomplete chart.');
  return record as VaultData;
}
