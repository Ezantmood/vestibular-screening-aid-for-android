import type { CaptureProof } from '../src/camera/frameAudit';
import { keepPrevious } from '../src/clinic/battery';
import { reviewable } from './capture/measurement';
import {
  BATTERY,
  DAY_MS,
  type ClinicTestId,
  type ExamSession,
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
import type { DisplaySample } from '../src/clinic/assessment';
import type { CameraEvidence } from '../src/camera/frameRate';
import type { LocalPasskey } from './unlock';

export type Identity = { uid: string; email: string; emailVerified: boolean };
export type Result = ExamSession & {
  display?: DisplaySample[];
  source: 'browser-camera';
  evidence: CameraEvidence;
  proof?: CaptureProof;
  mapping: 'relative' | 'checked';
  mode: 'left' | 'right' | 'both';
  analysedFrames: number;
  processingMs: number;
  capture?: {
    width: number;
    height: number;
    facing: 'user' | 'environment' | 'unknown';
    medianLatencyMs: number | null;
    p95LatencyMs: number | null;
    sameImages: number;
    displayFrames: number;
    maxDisplayGapMs: number;
    dropped: number;
    invalidReason?:
      'signal' | 'clock' | 'display' | 'calibration' | 'slow' | 'interruption' | 'fragmented';
  };
};
export type TrialDraft = {
  id: string;
  ownerUid: string;
  updatedAt: number;
  patientId: string | null;
  plan: ClinicTestId[];
  skipped: ClinicTestId[];
  entries: Result[];
};
type Checkpoint = Omit<TrialDraft, 'ownerUid' | 'updatedAt'>;
export type Chart = Omit<VaultData, 'sessions'> & {
  sessions: Result[];
  drafts: TrialDraft[];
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
  drafts: TrialDraft[];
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
  | { type: 'checkpoint'; value: Checkpoint }
  | { type: 'discard'; id: string }
  | { type: 'results'; entries: Result[]; draftId?: string }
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
  return { ...emptyVault(), sessions: [], drafts: [], logos: {}, unlock: {} };
}

function validDraft(d: TrialDraft) {
  if (
    !fieldsOnly(d, ['id', 'patientId', 'ownerUid', 'updatedAt', 'entries', 'skipped', 'plan']) ||
    typeof d.id !== 'string' ||
    !d.id ||
    !d.ownerUid ||
    !Number.isFinite(d.updatedAt) ||
    !Array.isArray(d.plan) ||
    !Array.isArray(d.entries) ||
    !d.entries.length ||
    !Array.isArray(d.skipped)
  )
    return false;
  const set = d.plan.length === BATTERY.length;
  if (
    set
      ? !BATTERY.every((test, i) => d.plan[i] === test)
      : d.plan.length !== 1 || ![...BATTERY, 'npc'].includes(d.plan[0])
  )
    return false;
  const ids = [...d.skipped, ...d.entries.map((e) => e.testId)];
  return (
    new Set(ids).size === ids.length &&
    ids.every((id) => d.plan.includes(id)) &&
    d.entries.every(
      (r) =>
        r.source === 'browser-camera' &&
        r.trial === d.entries[0].trial &&
        r.ownerUid === d.ownerUid &&
        r.patientId === d.patientId &&
        (set ? r.batteryId === d.id : !r.batteryId) &&
        permissible(r),
    )
  );
}
// Positive field lists at the storage boundary prevent a nested video,
// raw mesh or camera identifier being persisted in a result or draft.
function fieldsOnly(value: object, fields: readonly string[]) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => fields.includes(key))
  );
}
function summary(value: object, fields: readonly string[]) {
  return (
    fieldsOnly(value, fields) &&
    Object.values(value).every((x) => x == null || typeof x === 'string' || Number.isFinite(x))
  );
}
function permissible(r: Result) {
  if (
    !fieldsOnly(r, [
      'id',
      'ownerUid',
      'patientId',
      'batteryId',
      'testId',
      'createdAt',
      'source',
      'trial',
      'mode',
      'quality',
      'mapping',
      'normGroup',
      'fps',
      'deviceModel',
      'durationMs',
      'trace',
      'signal',
      'rows',
      'display',
      'clinicianNote',
      'npcCm',
      'calibration',
      'analysedFrames',
      'processingMs',
      'capture',
      'evidence',
      'proof',
      'issue',
    ])
  )
    return false;
  const { proof, evidence, calibration, trace, rows, capture, display, signal, ...info } = r;
  return (
    Object.values(info).every((x) => x == null || typeof x === 'string' || Number.isFinite(x)) &&
    typeof r.id === 'string' &&
    !!r.id &&
    typeof r.clinicianNote === 'string' &&
    r.clinicianNote.length <= 2000 &&
    [...BATTERY, 'npc'].includes(r.testId) &&
    (!r.batteryId || r.testId !== 'npc') &&
    (r.testId !== 'npc' || r.mode === 'both') &&
    ['GOOD_DATA', 'POOR_DATA', 'RECORDED', 'INVALID'].includes(r.quality) &&
    summary(evidence, [
      'requested',
      'configured',
      'received',
      'mediaCadence',
      'elapsedMs',
      'frames',
      'duplicates',
      'gaps',
      'longestGapMs',
      'path',
      'result',
    ]) &&
    evidence.requested === 120 &&
    (r.trial === undefined || reviewable(r)) &&
    (proof === undefined ||
      summary(proof, [
        'version',
        'sensorHz',
        'wallHz',
        'mediaHz',
        'elapsedMs',
        'minimumInSecond',
        'largestGapMs',
        'maxClockErrorMs',
        'frames',
      ])) &&
    (!calibration || summary(calibration, ['recordedAt', 'points', 'frames'])) &&
    (!signal || summary(signal, ['observedMs', 'observedFrames'])) &&
    (!capture ||
      summary(capture, [
        'width',
        'height',
        'facing',
        'medianLatencyMs',
        'p95LatencyMs',
        'sameImages',
        'displayFrames',
        'maxDisplayGapMs',
        'dropped',
        'invalidReason',
      ])) &&
    (!display ||
      (Array.isArray(display) &&
        display.every((p) => summary(p, ['x', 'y', 'stripe', 'tMs', 'requestedMs'])))) &&
    Array.isArray(rows) &&
    (r.quality !== 'INVALID' || rows.length === 0) &&
    rows.every(
      (m) =>
        summary(m, ['id', 'label', 'value', 'unit', 'flag', 'source']) && m.flag === 'unscored',
    ) &&
    Array.isArray(trace) &&
    trace.every(
      (t) =>
        fieldsOnly(t, ['eyeSide', 'points']) &&
        ['left', 'right'].includes(t.eyeSide) &&
        Array.isArray(t.points) &&
        t.points.every(
          (p) =>
            fieldsOnly(p, ['x', 'y', 'tMs']) &&
            Number.isFinite(p.tMs) &&
            (p.x === null || Number.isFinite(p.x)) &&
            (p.y === null || Number.isFinite(p.y)),
        ),
    )
  );
}
export function decodeChart(json: string): Chart {
  const data = parseVault(json) as Chart;
  if (data.drafts === undefined) data.drafts = [];
  if (
    !Array.isArray(data.drafts) ||
    data.drafts.some((d) => !validDraft(d) || !data.profiles.some((p) => p.uid === d.ownerUid)) ||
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
        !permissible(r) ||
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
    drafts: data.drafts
      .filter(
        (d) =>
          d.ownerUid === uid &&
          Date.now() - d.updatedAt < DAY_MS &&
          (d.patientId === null || allowed.has(d.patientId)),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt),
    sessions: (visibleSessions(data.sessions, profile.role, uid) as Result[]).filter(
      (r) => r.patientId === null || allowed.has(r.patientId),
    ),
    activity: data.audit.filter((e) => admin || e.uid === uid).reverse(),
  };
}

function purge(data: Chart, remove: (patient: Patient) => boolean) {
  const ids = new Set(data.patients.filter(remove).map((p) => p.id));
  data.patients = data.patients.filter((p) => !ids.has(p.id));
  data.drafts = data.drafts.filter((d) => d.patientId === null || !ids.has(d.patientId));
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
  data.drafts = data.drafts.filter((d) => now - d.updatedAt < DAY_MS);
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
    case 'checkpoint': {
      const draft = { ...change.value, updatedAt: now, ownerUid: uid };
      if (draft.patientId !== null) patient(draft.patientId);
      const previous = data.drafts.find((d) => d.id === draft.id);
      if (
        previous &&
        (previous.ownerUid !== uid ||
          previous.patientId !== draft.patientId ||
          previous.plan.join('/') !== draft.plan.join('/'))
      )
        denied();
      if (
        previous &&
        previous.entries.some((old) => {
          const next = draft.entries?.find((entry) => entry.testId === old.testId);
          return (
            !reviewable(old) ||
            !next ||
            old.trial !== next.trial ||
            (old.id !== next.id &&
              (keepPrevious(old, next) ||
                (old.quality !== 'POOR_DATA' && next.quality === 'POOR_DATA') ||
                old.clinicianNote !== next.clinicianNote))
          );
        })
      )
        invalid();
      if (
        !validDraft(draft) ||
        draft.entries.some((e) => !reviewable(e) || e.clinicianNote.length > 2000)
      )
        invalid();
      data.drafts = [...data.drafts.filter((d) => d.id !== draft.id), draft];
      return;
    }
    case 'discard': {
      if (data.drafts.some((d) => d.id === change.id && d.ownerUid !== uid)) denied();
      data.drafts = data.drafts.filter((d) => d.id !== change.id);
      return;
    }
    case 'results': {
      const first = change.entries[0];
      if (
        !first ||
        change.entries.some((entry) => entry.trial !== first.trial || !reviewable(entry)) ||
        change.entries.length > 6 ||
        (change.entries.length > 1 && !first.batteryId) ||
        new Set(change.entries.map((r) => r.testId)).size !== change.entries.length
      )
        invalid();
      const ownerUid = first.patientId === null ? uid : patient(first.patientId).ownerUid;
      if (first.batteryId && data.sessions.some((s) => s.batteryId === first.batteryId)) invalid();
      // Reject the whole set before touching the chart, even when the
      // malformed row or stale draft is the last one checked.
      const draft = change.draftId ? data.drafts.find((d) => d.id === change.draftId) : undefined;
      if (draft && (draft.ownerUid !== uid || draft.patientId !== first.patientId)) denied();
      if (
        draft &&
        draft.entries.some(
          (old) =>
            !reviewable(old) ||
            !change.entries.some(
              (next) =>
                next.trial === old.trial &&
                next.id === old.id &&
                next.testId === old.testId &&
                next.batteryId === old.batteryId,
            ),
        )
      )
        invalid();
      if (new Set(change.entries.map((entry) => entry.id)).size !== change.entries.length)
        invalid();
      for (const r of change.entries) {
        if (
          r.source !== 'browser-camera' ||
          r.ownerUid !== uid ||
          !permissible(r) ||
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
      }
      const accepted = change.entries.map((r) => ({
        ...r,
        ownerUid,
        clinicianNote: clean(r.clinicianNote, 2000),
      }));
      for (const r of accepted) {
        data.sessions.push(r);
        event('test', r.testId);
      }
      if (change.draftId) {
        data.drafts = data.drafts.filter((d) => d.id !== change.draftId);
      }
      const latest = change.entries
        .map((e) => e.calibration)
        .filter((e) => e !== undefined)
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
      if (latest && !first.trial) data.settingsByUid[uid].lastCalibration = latest;
      return;
    }
    case 'note': {
      const entry =
        data.sessions.find(
          (r) =>
            r.id === change.id &&
            ((admin && (!r.trial || r.patientId !== null)) || r.ownerUid === uid),
        ) ?? denied();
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
        data.drafts = data.drafts.filter((d) => d.ownerUid !== uid);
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
