import {
  defaultSettings,
  emptyVault,
  type Lang,
  type ClinicProfile,
  type AuditEvent,
  type ClinicSettings,
  type Patient,
  type VaultData,
  type Role,
} from '../src/clinic/types';
import {
  ensureProfile,
  isPurged,
  patientFieldError,
  setRole,
  visibleSessions,
  ownedPatients,
  newId,
} from '../src/clinic/rules';
import { parseVault } from '../src/clinic/vaultData';
import type { WebResult } from '../web/pdf';
import type { CameraEvidence } from '../src/camera/frameRate';
import type { LocalPasskey } from './unlock';

export type Identity = { uid: string; email: string; emailVerified: boolean };
export type Result = WebResult & {
  source: 'browser-camera';
  evidence: CameraEvidence;
  mapping: 'relative' | 'checked';
  mode: 'left' | 'right' | 'both';
  analysedFrames: number;
  processingMs: number;
};
export type Chart = Omit<VaultData, 'sessions'> & {
  sessions: Result[];
  logos: Record<string, string>;
  unlock: Record<string, LocalPasskey>;
};
export type ChartView = {
  revision: number;
  profile: ClinicProfile;
  staff: ClinicProfile[];
  settings: ClinicSettings;
  logo?: string;
  unlock?: LocalPasskey;
  patients: Patient[];
  sessions: Result[];
  activity: AuditEvent[];
};
export type FormFields = Pick<Patient, 'name' | 'birthDate' | 'sex' | 'externalId' | 'notes'>;
export type ClinicianFields = Pick<ClinicProfile, 'name' | 'specialty' | 'workplace'>;
export type Change =
  | { type: 'open'; lang: Lang; login: boolean }
  | { type: 'settings'; patch: Partial<Omit<ClinicSettings, 'demoMode'>> }
  | { type: 'profile'; fields: ClinicianFields; logo?: string }
  | { type: 'role'; uid: string; role: Role }
  | { type: 'passkey'; value?: LocalPasskey }
  | { type: 'patient'; id: string; fields: FormFields; create: boolean }
  | { type: 'delete' | 'restore'; id: string }
  | { type: 'results'; entries: Result[] }
  | { type: 'note'; id: string; note: string }
  | { type: 'export'; patientId: string | null; test: string }
  | { type: 'logout'; wipe: boolean }
  | { type: 'purge' };

export class ClinicProblem extends Error {
  constructor(
    public reason:
      | 'permission'
      | 'invalid'
      | 'duplicate'
      | 'last-admin'
      | 'stale'
      | 'storage'
      | 'locked'
      | 'account',
  ) {
    super(reason);
  }
}
const denied = (): never => {
  throw new ClinicProblem('permission');
};
const invalid = (): never => {
  throw new ClinicProblem('invalid');
};

export function emptyChart(): Chart {
  return { ...emptyVault(), sessions: [], logos: {}, unlock: {} };
}

export function decodeChart(json: string): Chart {
  const data = parseVault(json) as Chart;
  if (
    !data.logos ||
    !data.unlock ||
    typeof data.logos !== 'object' ||
    typeof data.unlock !== 'object' ||
    Array.isArray(data.logos) ||
    Array.isArray(data.unlock) ||
    data.profiles.some((p) => !Object.hasOwn(data.settingsByUid, p.uid)) ||
    (data.profiles.length > 0 && !data.profiles.some((p) => p.role === 'admin')) ||
    data.patients.some((p) => !data.profiles.some((s) => s.uid === p.ownerUid)) ||
    data.sessions.some(
      (r) =>
        r.source !== 'browser-camera' ||
        !r.evidence ||
        !data.profiles.some((p) => p.uid === r.ownerUid) ||
        (r.patientId !== null &&
          !data.patients.some((p) => p.id === r.patientId && r.ownerUid === p.ownerUid)),
    ) ||
    Object.values(data.logos).some(
      (v) => typeof v !== 'string' || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v),
    )
  )
    throw new ClinicProblem('locked');
  return data;
}

export function requireIdentity(who: Identity) {
  if (
    !who.emailVerified ||
    !who.email ||
    !who.uid ||
    who.uid === 'simulation' ||
    who.uid in Object.prototype
  )
    throw new ClinicProblem('account');
}
export function viewFor(data: Chart, who: Identity, revision: number): ChartView {
  requireIdentity(who);
  const uid = who.uid;
  const profile = data.profiles.find((p) => p.uid === uid) ?? denied();
  const admin = profile.role === 'admin';
  const patients = ownedPatients(data.patients, profile.role, uid).filter(
    (p) => !isPurged(p, Date.now()),
  );
  const allowed = new Set(patients.filter((p) => !p.deletedAt).map((p) => p.id));
  return {
    revision,
    profile,
    staff: admin ? data.profiles : [profile],
    settings: data.settingsByUid[uid],
    logo: data.logos[uid],
    unlock: data.unlock[uid],
    patients,
    sessions: (visibleSessions(data.sessions, profile.role, uid) as Result[]).filter(
      (r) => r.patientId === null || allowed.has(r.patientId),
    ),
    activity: data.audit.filter((e) => admin || e.uid === uid).reverse(),
  };
}

function purge(data: Chart, remove: (patient: Patient) => boolean) {
  const ids = new Set(data.patients.filter(remove).map((p) => p.id));
  data.patients = data.patients.filter((p) => !ids.has(p.id));
  data.sessions = data.sessions.filter((r) => r.patientId === null || !ids.has(r.patientId));
}
function clean(value: string, max: number) {
  const result = value.normalize('NFC').trim();
  if (result.length > max || /[\u202A-\u202E\u2066-\u2069]/u.test(result)) invalid();
  return result;
}

// All writes recheck the active account, patient owner and local role against
// the decrypted revision, independent of which controls the UI displayed.
export function applyChange(data: Chart, who: Identity, change: Change, now = Date.now()) {
  requireIdentity(who);
  const { uid, email } = who;
  const at = new Date(now).toISOString();
  const event = (action: AuditEvent['action'], detail = '') => {
    data.audit.push({ action, uid, at, detail });
    if (data.audit.length > 400) data.audit.splice(0, data.audit.length - 400);
  };
  purge(data, (p) => isPurged(p, now));
  if (change.type === 'open') {
    data.profiles = ensureProfile(data.profiles, uid, email).map((p) =>
      p.uid === uid ? { ...p, email } : p,
    );
    data.settingsByUid[uid] ??= { ...defaultSettings(), language: change.lang };
    if (change.login) event('login');
    return;
  }
  const actor = data.profiles.find((p) => p.uid === uid) ?? denied();
  const admin = actor.role === 'admin';
  const patient = (id: string, removed = false) =>
    data.patients.find(
      (p) => p.id === id && (admin || p.ownerUid === uid) && (p.deletedAt !== null) === removed,
    ) ?? denied();
  switch (change.type) {
    case 'settings': {
      const next = { ...data.settingsByUid[uid], ...change.patch, demoMode: false };
      if (
        !['en', 'vi'].includes(next.language) ||
        !['adult', 'older-adult'].includes(next.normGroup)
      )
        invalid();
      data.settingsByUid[uid] = next;
      return;
    }
    case 'profile':
      actor.name = clean(change.fields.name, 80);
      actor.workplace = clean(change.fields.workplace, 90);
      actor.specialty = clean(change.fields.specialty, 90);
      if (change.logo) {
        if (change.logo.length > 2000100) invalid();
        data.logos[uid] = change.logo;
      } else delete data.logos[uid];
      return;
    case 'passkey':
      if (change.value) data.unlock[uid] = change.value;
      else delete data.unlock[uid];
      return;
    case 'role': {
      if (!admin || !data.profiles.some((p) => p.uid === change.uid)) denied();
      const next = setRole(data.profiles, change.uid, change.role);
      if (next.find((p) => p.uid === change.uid)?.role !== change.role)
        throw new ClinicProblem('last-admin');
      data.profiles = next;
      return;
    }
    case 'patient': {
      const { name, externalId, notes, birthDate, sex } = change.fields;
      if (
        patientFieldError(change.fields, now) ||
        !['male', 'female', 'other', 'unspecified'].includes(sex) ||
        !change.id
      )
        invalid();
      const fields = {
        name: clean(name, 80),
        externalId: clean(externalId, 40),
        notes: clean(notes, 2000),
        birthDate: birthDate.trim(),
        sex,
        updatedAt: at,
      };
      const current = change.create ? null : patient(change.id);
      const ownerUid = current?.ownerUid ?? uid;
      if (
        fields.externalId &&
        data.patients.some(
          (p) =>
            p.id !== change.id &&
            p.ownerUid === ownerUid &&
            p.externalId.toLowerCase() === fields.externalId.toLowerCase(),
        )
      )
        throw new ClinicProblem('duplicate');
      if (current) Object.assign(current, fields);
      else {
        if (data.patients.some((p) => p.id === change.id)) invalid();
        data.patients.push({ ...fields, ownerUid, id: change.id, createdAt: at, deletedAt: null });
      }
      event(current ? 'patient-edit' : 'patient-create', change.id);
      return;
    }
    case 'restore':
    case 'delete': {
      const restoring = change.type === 'restore';
      const p = patient(change.id, restoring);
      p.updatedAt = at;
      p.deletedAt = restoring ? null : at;
      event(restoring ? 'patient-restore' : 'patient-delete', p.id);
      return;
    }
    case 'results': {
      const first = change.entries[0];
      if (
        !first ||
        change.entries.length > 6 ||
        new Set(change.entries.map((r) => r.testId)).size !== change.entries.length
      )
        invalid();
      const ownerUid = first.patientId === null ? uid : patient(first.patientId).ownerUid;
      if (first.batteryId && data.sessions.some((s) => s.batteryId === first.batteryId)) invalid();
      for (const r of change.entries) {
        if (
          r.source !== 'browser-camera' ||
          r.ownerUid !== uid ||
          !r.evidence ||
          r.patientId !== first.patientId ||
          r.batteryId !== first.batteryId ||
          data.sessions.some((s) => s.id === r.id) ||
          (r.quality === 'INVALID' && r.rows.length)
        )
          invalid();
        if (
          r.testId === 'npc' &&
          r.quality !== 'INVALID' &&
          (r.npcCm === null || !Number.isFinite(r.npcCm) || r.npcCm < 0 || r.npcCm > 40)
        )
          invalid();
        data.sessions.push({ ...r, ownerUid, clinicianNote: clean(r.clinicianNote, 2000) });
        event('test', r.testId);
      }
      return;
    }
    case 'note': {
      const entry =
        data.sessions.find((r) => r.id === change.id && (admin || r.ownerUid === uid)) ?? denied();
      if (entry.patientId) patient(entry.patientId);
      entry.clinicianNote = clean(change.note, 2000);
      event('test', entry.testId + ' / note');
      return;
    }
    case 'export':
      if (change.patientId) patient(change.patientId);
      event('pdf', change.test);
      return;
    case 'logout':
      if (change.wipe) {
        purge(data, (p) => p.ownerUid === uid);
        data.sessions = data.sessions.filter((r) => r.ownerUid !== uid);
        delete data.unlock[uid];
        delete data.logos[uid];
        data.settingsByUid[uid] = defaultSettings();
        actor.name = '';
        actor.workplace = '';
        actor.specialty = '';
        data.audit = data.audit.filter((a) => a.uid !== uid);
        event('wipe', 'account');
      }
      event('logout');
      return;
    case 'purge':
      return;
  }
}
export const recordId = newId;
