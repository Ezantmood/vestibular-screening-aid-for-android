import type { ExamSession, Lang, Patient, VaultData } from './types';

export type PatientDraft = Pick<Patient, 'name' | 'birthDate' | 'sex' | 'externalId' | 'notes'>;
export class RecordChanged extends Error {}

export function recordKey(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[\s-]/g, '');
}

// Dates of birth are calendar dates. Never convert them through a time zone.
export function displayBirthDate(value: string, lang: Lang) {
  return lang === 'vi' ? value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1') : value;
}

export function birthInput(text: string, lang: Lang) {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return displayBirthDate(value, lang);
  // Format only complete input. Leave partial edits and extra digits visible for correction.
  if (lang === 'vi') {
    return value.replace(/^(\d{2})(\d{2})(\d{4})$/, '$1/$2/$3');
  }
  return value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
}

export function recordDraft(patient: Patient | null, lang: Lang): PatientDraft {
  return {
    name: patient?.name ?? '',
    birthDate: displayBirthDate(patient?.birthDate ?? '', lang),
    sex: patient?.sex ?? 'unspecified',
    externalId: patient?.externalId ?? '',
    notes: patient?.notes ?? '',
  };
}

export function normaliseDraft(draft: PatientDraft, lang: Lang): PatientDraft {
  const input = birthInput(draft.birthDate, lang);
  return {
    name: draft.name.trim(),
    birthDate: lang === 'vi' ? input.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1') : input,
    sex: draft.sex,
    externalId: draft.externalId.trim(),
    // Preserve existing whitespace and line breaks when another field is edited.
    notes: draft.notes,
  };
}

export function sameFields(a: PatientDraft, b: PatientDraft) {
  return (
    a.name === b.name &&
    a.birthDate === b.birthDate &&
    a.sex === b.sex &&
    a.externalId === b.externalId &&
    a.notes === b.notes
  );
}

export function sameRecord(a: Patient, b: Patient) {
  return (
    a.id === b.id &&
    a.ownerUid === b.ownerUid &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt &&
    a.deletedAt === b.deletedAt &&
    sameFields(a, b)
  );
}

// A warning only. Never use a name or public ID to select, overwrite or merge a record.
export function possibleDuplicate(
  patients: readonly Patient[],
  initial: Patient | null,
  next: PatientDraft,
) {
  const code = recordKey(next.externalId);
  const name = recordKey(next.name);
  const checkCode = code && (!initial || recordKey(initial.externalId) !== code);
  const checkIdentity =
    name && (!initial || recordKey(initial.name) !== name || initial.birthDate !== next.birthDate);
  const others = patients.filter((p) => p.id !== initial?.id && p.deletedAt === null);
  if (checkCode && others.some((p) => recordKey(p.externalId) === code)) return 'code';
  if (
    checkIdentity &&
    others.some((p) => recordKey(p.name) === name && p.birthDate === next.birthDate)
  )
    return 'identity';
  return null;
}

// Only a saved, unchanged visit on the original chart can receive a draft note.
export function noteTarget(data: VaultData, uid: string, original: ExamSession) {
  const actor = data.profiles.find((p) => p.uid === uid);
  if (!actor || data.settingsByUid[uid]?.demoMode) return;
  const matches = data.sessions.filter((s) => s.id === original.id);
  const session = matches[0];
  if (
    matches.length !== 1 ||
    session.ownerUid !== uid ||
    original.ownerUid !== uid ||
    session.patientId !== original.patientId ||
    session.testId !== original.testId ||
    session.createdAt !== original.createdAt ||
    session.clinicianNote !== original.clinicianNote
  )
    return;
  if (session.patientId !== null) {
    const records = data.patients.filter((p) => p.id === session.patientId);
    const target = records[0];
    if (
      records.length !== 1 ||
      target.deletedAt !== null ||
      (actor.role !== 'admin' && target.ownerUid !== uid)
    )
      return;
  }
  return session;
}
