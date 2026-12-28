import { fileRateText } from '../../camera/fileRate';
import {
  eligibleNativeResult,
  nativeMeasurementAvailable,
  requiresNativeMeasurement,
} from '../../clinic/nativeMeasurement';
import SourceCheck from './SourceCheck';
import { useAudioPlayer } from 'expo-audio';
import { ChevronDown, ChevronUp, Settings } from 'lucide-react-native';
import { clinicColors } from './clinicTheme';
import {
  BackHeader,
  BrandIcon,
  HomeAction,
  LocalNotice,
  LockedNotice,
  RowGroup,
  TestTile,
  faces,
} from './Visual';
import { Guide, GuideDetail } from './Guide';
import { Records, displayBirthDate, patientDescription } from './Records';
import { PageScroll, useAndroidBack, useReturnRow, useScreenTrail } from './navigation';
import FeedbackDialog from './FeedbackDialog';
import type { EyeDiagnostics } from '../../eyetracking/livePupils';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Keyboard,
  Platform,
  Pressable,
  useWindowDimensions,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../../auth/AuthProvider';
import {
  orderedBattery,
  keepPrevious,
  sameSlot,
  mergeRecordedSessions,
  type BatteryOutcomes,
} from '../../clinic/battery';
import { parseNpcCm } from '../../clinic/protocols';
import { fill, flagLabel, readingFor, t, testInfo } from '../../clinic/copy';
import { clinicLogoDataUri, pickAndSaveClinicLogo, removeClinicLogo } from '../../clinic/logoFile';
import { reportHtml } from '../../clinic/reportHtml';
import {
  hasMetricValue,
  metricText,
  resultDate,
  resultMetricLabel,
  resultQuality,
  signalLabel,
} from '../../clinic/reportValues';
import { cleanAbandonedRecordings, type ReviewClip } from '../../camera/temporaryRecording';
import { backUpSample, restoreSample, type SAMPLE_BACKUP } from '../../clinic/sampleBackup';
import {
  daysLeft,
  deletedPatients,
  ensureProfile,
  isPurged,
  newId,
  ownedPatients,
  patientFieldError,
  qualityRank,
  rowsFromEyeTest,
  searchPatients,
  sessionsFor,
  setRole,
  TEST_ORDER,
  visibleSessions,
  worstFlag,
} from '../../clinic/rules';
import {
  BATTERY,
  defaultSettings,
  emptyVault,
  type CalibrationObservation,
  type ClinicSettings,
  type ClinicTestId,
  type ExamSession,
  type EyeSignalSummary,
  type EyeTrace,
  type ResultIssue,
  type MetricRow,
  type Patient,
  type Role,
  type Sex,
  type VaultData,
} from '../../clinic/types';
import { audit, deleteRecordingFile, updateVault, wipeClinicalData } from '../../clinic/vault';
import type { CalibrationResult } from '../../eyetracking/calibration/types';
import type { EyeTestResult } from '../../tests/metrics/types';
import type { MvpTestId } from '../../tests/types';
import { CameraButton, cameraColors } from '../components/CameraUI';
import EyeSignalDetails from '../components/EyeSignalDetails';
import CalibrationScreen from '../screens/CalibrationScreen';
import StimulusScreen from '../screens/StimulusScreen';
import { Chip, Field, flagColor, TraceChart, TrendChart } from './bits';
import { TargetSketch } from './GuidePlayer';
import RecordingReview from './RecordingReview';
import ExtendedRun, { type ExtendedDraft } from './ExtendedRun';

type Screen =
  | {
      id:
        | 'tutorial'
        | 'home'
        | 'patients'
        | 'deleted'
        | 'settings'
        | 'account'
        | 'roles'
        | 'preferences'
        | 'privacy'
        | 'history'
        | 'source-check'
        | 'audit'
        | 'instructions'
        | 'calibrate'
        | 'run'
        | 'extended'
        | 'report'
        | 'battery-summary';
    }
  | { id: 'form'; patientId: string | null }
  | { id: 'patient'; patientId: string }
  | { id: 'setup'; patientId: string | null; anonymous: boolean }
  | { id: 'compare'; patientId: string }
  | { id: 'guide-detail'; testId: ClinicTestId }
  | { id: 'replay'; sessionId: string; patientId: string | null }
  | { id: 'battery-item'; testId: ClinicTestId };

type Draft = {
  patientId: string | null;
  anonymous: boolean;
  tests: ClinicTestId[];
  index: number;
  batteryId?: string;
  startedAt: string;
  retaking?: boolean;
};
type Pending = {
  testId: ClinicTestId;
  quality: ExamSession['quality'];
  rows: MetricRow[];
  trace: EyeTrace[];
  fps: number | null;
  durationMs: number | null;
  npcCm: number | null;
  npcMarked: boolean;
  clip?: ReviewClip;
  eyeDiagnostics?: EyeDiagnostics;
  notice?: string;
  savedId: string | null;
  capturedAt?: string;
  attemptId?: string;
  signal?: EyeSignalSummary;
  issue?: ResultIssue;
};
type FormState = { name: string; birthDate: string; sex: Sex; externalId: string; notes: string };

const blankForm = (): FormState => ({
  name: '',
  birthDate: '',
  sex: 'unspecified',
  externalId: '',
  notes: '',
});

function deviceLabel(): string {
  const name = Constants.deviceName?.trim();
  return name ? name : Platform.OS;
}

function isCore(id: ClinicTestId): id is MvpTestId {
  return id === 'smooth-pursuit' || id === 'horizontal-saccades';
}

function sexLabel(lang: VaultData['settingsByUid'][string]['language'], sex: Sex): string {
  if (sex === 'female') return t(lang, 'female');
  if (sex === 'male') return t(lang, 'male');
  if (sex === 'other') return t(lang, 'other');
  return t(lang, 'unspecified');
}

function batteryResults(sessions: readonly ExamSession[], batteryId: string | undefined) {
  if (!batteryId) return [];
  const filtered = sessions.filter((session) => session.batteryId === batteryId);
  return TEST_ORDER.flatMap(
    (testId) => filtered.find((session) => session.testId === testId) ?? [],
  );
}

function useRecordView(vault: VaultData, uid: string | null, nowMs: number) {
  return useMemo(() => {
    const actor = vault.profiles.find((item) => item.uid === uid);
    if (!actor || vault.settingsByUid[actor.uid]?.demoMode)
      return { patients: [], removed: [], sessions: [] };
    const owned = ownedPatients(vault.patients, actor.role, actor.uid);
    const patients = searchPatients(owned, '', nowMs);
    const activeIds = new Set(patients.map((patient) => patient.id));
    const sessions = visibleSessions(vault.sessions, actor.role, actor.uid).filter(
      (session) => session.patientId === null || activeIds.has(session.patientId),
    );
    return { patients, removed: deletedPatients(owned, nowMs), sessions };
  }, [vault, uid, nowMs]);
}

export default function ClinicApp() {
  const auth = useAuth();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const uid = auth.uid;
  const email = auth.email ?? '';
  const startedAt = auth.startedAtMs;
  const [vault, setVault] = useState<VaultData>(emptyVault);
  const [screen, setScreen] = useState<Screen>({ id: 'home' });
  const navigation = useScreenTrail<Screen>(screen, setScreen);
  const { reset: resetScreen } = navigation;
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 285 || height / fontScale < 485;
  const [expandedGuide, setExpandedGuide] = useState(false);
  const [formError, setFormError] = useState<'name' | 'birthDate' | null>(null);
  const nameInput = useRef<TextInput>(null);
  const birthInput = useRef<TextInput>(null);
  const [writingForm, setWritingForm] = useState(false);
  const writingRecord = useRef(false);
  const signedIn = useRef(false);
  const [optionalFields, setOptionalFields] = useState(false);
  const [expandedPatient, setExpandedPatient] = useState<{ id: string; y: number } | null>(null);
  const [booted, setBooted] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [locked, setLocked] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<FormState>(blankForm);
  const [picked, setPicked] = useState<ClinicTestId[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [outcomes, setOutcomes] = useState<BatteryOutcomes>({});
  const [savingBattery, setSavingBattery] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [npcInput, setNpcInput] = useState('');
  const [note, setNote] = useState('');
  const [profileDraft, setProfileDraft] = useState({ name: '', specialty: '', workplace: '' });
  const [banner, setBanner] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<CalibrationObservation>();
  const [technicalCalibration, setTechnicalCalibration] = useState(false);
  const [testCalibration, setTestCalibration] = useState<CalibrationResult | null>(null);
  const [showClip, setShowClip] = useState(false);
  const [compareMetric, setCompareMetric] = useState<Record<string, string>>({});
  const [calibrationReturn, setCalibrationReturn] = useState<'home' | 'instructions'>(
    'instructions',
  );
  const [advanceAfterCalibration, setAdvanceAfterCalibration] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sample, setSample] = useState<typeof SAMPLE_BACKUP | null>(null);
  const writingResult = useRef(false);
  const wipeConfirmed = useRef(false);

  useEffect(() => {
    if (!uid || !auth.email) return;
    signedIn.current = true;
    let live = true;
    const accountEmail = auth.email;
    void (async () => {
      try {
        try {
          cleanAbandonedRecordings();
        } catch {
          /* Retry at the next sign-in. */
        }
        const data = await updateVault((draftVault) => {
          draftVault.profiles = ensureProfile(draftVault.profiles, uid, accountEmail);
          if (!draftVault.settingsByUid[uid]) draftVault.settingsByUid[uid] = defaultSettings();
          const at = startedAt === null ? null : new Date(startedAt).toISOString();
          if (
            at &&
            !draftVault.audit.some(
              (event) => event.uid === uid && event.action === 'login' && event.at === at,
            )
          ) {
            audit(draftVault, { at, uid, action: 'login', detail: '' });
          }
        });
        if (!live) return;
        setVault(data);
        setNowMs(Date.now());
        resetScreen({ id: 'home' });
        setLocked(false);
        setBooted(true);
      } catch {
        if (!live) return;
        setLocked(true);
        setBooted(true);
      }
    })();
    return () => {
      live = false;
      signedIn.current = false;
    };
  }, [uid, auth.email, bootAttempt, startedAt, resetScreen]);

  useEffect(() => {
    if (!uid || screen.id !== 'account') return;
    let live = true;
    void clinicLogoDataUri(uid)
      .then((uri) => {
        if (live) setLogoPreview(uri);
      })
      .catch(() => {
        if (live) setLogoPreview(null);
      });
    return () => {
      live = false;
    };
  }, [uid, screen.id]);

  const clipUri = pending?.clip?.uri;
  useEffect(() => {
    if (!clipUri) return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        setShowClip(false);
        setPending((value) => (value ? { ...value, clip: undefined } : value));
      }
    });
    return () => {
      listener.remove();
      void deleteRecordingFile(clipUri);
    };
  }, [clipUri]);

  const profile = uid ? (vault.profiles.find((item) => item.uid === uid) ?? null) : null;
  const role: Role = profile?.role ?? 'clinician';
  const settings = (uid && vault.settingsByUid[uid]) || defaultSettings();
  const lang = settings.language;
  const vi = lang === 'vi';
  const canMeasure = nativeMeasurementAvailable();
  const measurementNotice = vi
    ? 'Đo đang khóa. Chưa xác minh 240 khung hình gốc mỗi giây.'
    : 'Measurement locked. 240 original frames per second are unverified.';
  const sourceTitle = vi ? 'Kiểm tra camera' : 'Camera check';
  const recordsTitle = vi ? 'Tìm hồ sơ' : 'Find records';
  const restoredNotice = vi ? 'Đã khôi phục hồ sơ.' : 'Record restored.';
  const deletedNotice = vi ? 'Đã chuyển vào hồ sơ đã xóa.' : 'Record moved to deleted records.';
  const historyTitle = vi ? 'Lịch sử ẩn danh' : 'Anonymous history';
  const preferencesTitle = vi ? 'Tùy chọn ứng dụng' : 'App preferences';
  const privacyTitle = vi ? 'Dữ liệu và quyền riêng tư' : 'Data and privacy';
  const roleTitle = vi ? 'Phân quyền' : 'Manage roles';
  const go = (next: Screen, row?: string) => {
    setBanner(null);
    setArmedDelete(false);
    navigation.push(next, row);
  };
  const goBack = () => {
    if (writingRecord.current) return;
    if (screen.id === 'form') {
      Keyboard.dismiss();
      setForm(blankForm());
    }
    setBanner(null);
    setArmedDelete(false);
    if (navigation.canGoBack) navigation.back();
    else resetScreen({ id: 'home' });
  };
  function openSource() {
    go({ id: 'source-check' }, screen.id === 'settings' ? 'source-settings' : 'home-camera');
  }
  const player = useAudioPlayer(require('../../../assets/confirm.wav'));
  function confirmSave() {
    if (!settings.confirmationSound || fullScreen) return;
    void player
      .seekTo(0)
      .then(() => player.play())
      .catch(() => undefined);
  }
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNowMs(Date.now());
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!vault.patients.some((patient) => isPurged(patient, nowMs))) return;
    let active = true;
    void updateVault(() => undefined)
      .then((data) => {
        if (active) setVault(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [nowMs, vault.patients]);

  const cameraCheck =
    screen.id === 'source-check' || (!canMeasure && requiresNativeMeasurement(screen.id));
  const fullScreen = ['run', 'extended', 'calibrate'].includes(screen.id);
  const childPage = navigation.canGoBack && !requiresNativeMeasurement(screen.id) && !cameraCheck;
  useAndroidBack(childPage && !feedbackOpen && booted && !locked ? goBack : undefined);

  async function commit(change: (data: VaultData) => void): Promise<VaultData> {
    const data = await updateVault(change);
    setVault(data);
    return data;
  }

  async function patchSettings(partial: Partial<ClinicSettings>) {
    if (!uid) return;
    await commit((data) => {
      const current = data.settingsByUid[uid] ?? defaultSettings();
      data.settingsByUid[uid] = { ...current, ...partial };
    });
    if (partial.language) auth.changeLanguage(partial.language);
  }

  async function signOut() {
    if (!uid) return;
    if (settings.wipeOnLogout && !wipeConfirmed.current) {
      Alert.alert(t(lang, 'wipe'), t(lang, 'wipeConfirm'), [
        { text: t(lang, 'back'), style: 'cancel' },
        {
          text: t(lang, 'signOut'),
          style: 'destructive',
          onPress: () => {
            wipeConfirmed.current = true;
            void signOut();
          },
        },
      ]);
      return;
    }
    try {
      if (settings.wipeOnLogout) {
        await wipeClinicalData(uid);
        await removeClinicLogo(uid);
      }
      await auth.logout();
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      wipeConfirmed.current = false;
    }
  }

  async function transferSample(action: 'save' | 'restore') {
    if (!uid || !settings.cloudBackup || sampleBusy) return;
    setSampleBusy(true);
    setBanner(null);
    try {
      if (action === 'save') {
        await backUpSample(uid);
        setSample(null);
        setBanner(t(lang, 'sampleSaved'));
      } else {
        const restored = await restoreSample(uid);
        setSample(restored);
        if (!restored) setBanner(t(lang, 'sampleMissing'));
      }
    } catch {
      setBanner(t(lang, 'sampleFailed'));
    } finally {
      setSampleBusy(false);
    }
  }

  function permittedPatient(data: VaultData, id: string, includeDeleted = false) {
    const actor = data.profiles.find((item) => item.uid === uid);
    return data.patients.find(
      (item) =>
        item.id === id &&
        actor &&
        (actor.role === 'admin' || item.ownerUid === actor.uid) &&
        (includeDeleted ? !isPurged(item, Date.now()) : item.deletedAt === null),
    );
  }

  function openForm(patient: Patient | null) {
    setOptionalFields(!!patient);
    setForm(
      patient
        ? {
            name: patient.name,
            birthDate: patient.birthDate,
            sex: patient.sex,
            externalId: patient.externalId,
            notes: patient.notes,
          }
        : blankForm(),
    );
    setFormError(null);
    go({ id: 'form', patientId: patient?.id ?? null }, patient ? 'patient-edit' : 'patient-new');
  }

  // Recheck the actor and the record against the freshly loaded vault, not just the rendered row.
  function requireRecordAccess(data: VaultData, allowed: boolean): asserts allowed {
    if (!signedIn.current) throw new Error('Account changed');
    if (
      uid &&
      allowed &&
      data.profiles.some((actor) => actor.uid === uid) &&
      !data.settingsByUid[uid]?.demoMode
    )
      return;
    setVault(data);
    setForm(blankForm());
    setExpandedPatient(null);
    setQuery('');
    resetScreen({ id: 'home' });
    throw new Error('Record unavailable');
  }

  async function saveForm(stamp: number) {
    if (!uid || settings.demoMode || screen.id !== 'form' || writingRecord.current) return;
    setBanner(null);
    const problem = patientFieldError(form, stamp);
    if (problem) {
      setFormError(problem);
      navigation.scroll.current?.scrollTo({ y: 0, animated: false });
      (problem === 'name' ? nameInput : birthInput).current?.focus();
      return;
    }
    const now = new Date(stamp).toISOString();
    const editingId = screen.patientId;
    const patientId = editingId ?? newId();
    Keyboard.dismiss();
    writingRecord.current = true;
    setWritingForm(true);
    try {
      await commit((data) => {
        if (editingId) {
          const patient = permittedPatient(data, editingId);
          requireRecordAccess(data, !!patient);
          patient.name = form.name.trim();
          patient.birthDate = form.birthDate.trim();
          patient.sex = form.sex;
          patient.externalId = form.externalId.trim();
          patient.notes = form.notes.trim();
          patient.updatedAt = now;
          audit(data, { at: now, uid, action: 'patient-edit', detail: patient.id });
          return;
        }
        requireRecordAccess(data, !data.patients.some((item) => item.id === patientId));
        const patient: Patient = {
          id: patientId,
          ownerUid: uid,
          name: form.name.trim(),
          birthDate: form.birthDate.trim(),
          sex: form.sex,
          externalId: form.externalId.trim(),
          notes: form.notes.trim(),
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        data.patients.push(patient);
        audit(data, { at: now, uid, action: 'patient-create', detail: patient.id });
      });
      setForm(blankForm());
      if (editingId) {
        navigation.back();
      } else {
        setQuery('');
        setExpandedPatient(null);
        setScreen({ id: 'patient', patientId });
      }
      setBanner(t(lang, 'saved'));
    } catch {
      setBanner(t(lang, 'failed'));
      navigation.scroll.current?.scrollTo({ y: 0, animated: false });
    } finally {
      writingRecord.current = false;
      setWritingForm(false);
    }
  }

  async function changeDeletion(patientId: string, restore: boolean) {
    if (!uid || settings.demoMode || writingRecord.current) return;
    const now = new Date().toISOString();
    writingRecord.current = true;
    setWritingForm(true);
    setBanner(null);
    try {
      await commit((data) => {
        const patient = permittedPatient(data, patientId, restore);
        requireRecordAccess(data, !!patient && (patient.deletedAt !== null) === restore);
        patient.deletedAt = restore ? null : now;
        patient.updatedAt = now;
        audit(data, {
          at: now,
          uid,
          action: restore ? 'patient-restore' : 'patient-delete',
          detail: patientId,
        });
      });
      setExpandedPatient(null);
      setArmedDelete(false);
      if (!restore) navigation.back();
      setBanner(restore ? restoredNotice : deletedNotice);
    } catch {
      setBanner(t(lang, 'failed'));
      navigation.scroll.current?.scrollTo({ y: 0, animated: false });
    } finally {
      writingRecord.current = false;
      setWritingForm(false);
    }
  }

  function openSetup(patientId: string | null, anonymous: boolean) {
    if (!canMeasure) return openSource();
    setPicked([]);
    setDraft(null);
    setOutcomes({});
    setPending(null);
    setBanner(null);
    setCalibration(undefined);
    setTestCalibration(null);
    setAdvanceAfterCalibration(false);
    setScreen({
      id: 'setup',
      patientId: settings.demoMode ? null : patientId,
      anonymous: anonymous || settings.demoMode,
    });
  }

  function beginInstructions() {
    if (!canMeasure || screen.id !== 'setup') return;
    if (picked.length === 0) {
      setBanner(t(lang, 'pickTest'));
      return;
    }
    setDraft({
      patientId: screen.patientId,
      anonymous: screen.anonymous,
      tests: picked,
      index: 0,
      startedAt: new Date().toISOString(),
      batteryId: picked.length > 1 ? newId() : undefined,
    });
    setOutcomes({});
    setBanner(null);
    setScreen({ id: 'instructions' });
  }

  function beginCalibration(technical = false) {
    if (!canMeasure || !draft?.tests[draft.index]) return;
    setBanner(null);
    setCalibration(undefined);
    setTestCalibration(null);
    setTechnicalCalibration(technical);
    setAdvanceAfterCalibration(false);
    setCalibrationReturn('instructions');
    setScreen({ id: 'calibrate' });
  }

  const previousKept =
    lang === 'vi'
      ? 'Lượt đo lại không đủ dữ liệu. Bộ đo vẫn giữ kết quả và ghi chú trước đó.'
      : 'The retake lacked usable data. The set keeps your earlier result and note.';

  function rememberAttempt(attempt: ExamSession) {
    setOutcomes((current) =>
      keepPrevious(current[attempt.testId], attempt)
        ? current
        : { ...current, [attempt.testId]: attempt },
    );
  }

  function acceptResult(next: Pending) {
    if (!canMeasure) return;
    setNpcInput(next.npcCm === null ? '' : String(next.npcCm));
    setNote('');
    setShowClip(false);
    const attempt = { ...next, attemptId: newId(), capturedAt: new Date().toISOString() };
    setPending(attempt);
    if (!settings.demoMode && uid) {
      void commit((data) =>
        audit(data, {
          at: new Date().toISOString(),
          uid,
          action: 'test',
          detail: next.testId,
        }),
      ).catch(() => setBanner(t(lang, 'failed')));
    }
    setBanner(null);
    if (uid && draft?.batteryId && (draft.retaking || draft.index === draft.tests.length - 1)) {
      const session = toSession(attempt, draft, uid, '');
      if (keepPrevious(outcomes[session.testId], session)) {
        // A rejected clip must never be displayed alongside the earlier attempt.
        setPending(null);
        setBanner(previousKept);
      } else rememberAttempt(session);
      setDraft({ ...draft, retaking: false });
      setScreen({ id: 'battery-summary' });
    } else {
      setScreen({ id: 'report' });
    }
  }

  function onEyeComplete(
    result: EyeTestResult,
    trace: EyeTrace[],
    capture: {
      fps: number | null;
      durationMs: number | null;
      clip?: ReviewClip;
      eyeDiagnostics?: EyeDiagnostics;
      relative?: { rows: MetricRow[]; trace: EyeTrace[]; signal: EyeSignalSummary };
    },
  ) {
    const testId = draft?.tests[draft.index];
    if (!testId) return;
    const calibrated = rowsFromEyeTest(result, settings.normGroup);
    const hasCalibrated = calibrated.some(hasMetricValue);
    const observed = capture.relative?.signal;
    acceptResult({
      testId,
      quality: hasCalibrated ? result.status : observed?.observedFrames ? 'RECORDED' : 'INVALID',
      rows: hasCalibrated ? calibrated : (capture.relative?.rows ?? []),
      trace: hasCalibrated ? trace : (capture.relative?.trace ?? []),
      signal: observed,
      fps: capture.fps,
      durationMs: capture.durationMs,
      npcCm: null,
      npcMarked: false,
      savedId: null,
      clip: capture.clip,
      eyeDiagnostics: capture.eyeDiagnostics,
    });
  }

  function onAnalysisFailure(capture: {
    fps: number | null;
    durationMs: number | null;
    eyeDiagnostics?: EyeDiagnostics;
  }) {
    const testId = draft?.tests[draft.index];
    if (!testId) return;
    acceptResult({
      testId,
      ...capture,
      quality: 'INVALID',
      rows: [],
      trace: [],
      npcCm: null,
      npcMarked: false,
      savedId: null,
      issue: 'decode-failed',
    });
  }

  function onExtended(result: ExtendedDraft) {
    acceptResult({ ...result, savedId: null });
  }

  function enteredResult(result: Pending): Pending {
    if (result.testId !== 'npc') return result;
    const npcCm = parseNpcCm(npcInput);
    return {
      ...result,
      npcCm,
      rows: result.rows.map((row) =>
        row.id === 'npc' ? { ...row, value: npcCm === null ? '—' : npcCm.toFixed(1) } : row,
      ),
    };
  }

  async function storeAttempts(attempts: ExamSession[]) {
    if (!canMeasure || !attempts.length || !attempts.every(eligibleNativeResult)) return false;
    const replacing = sessions.filter(
      (old) =>
        old.issue !== 'skipped' &&
        attempts.some((item) => item.id !== old.id && sameSlot(old, item)),
    );
    if (replacing.length) {
      const approved = await new Promise<boolean>((resolve) =>
        Alert.alert(
          lang === 'vi' ? 'Thay kết quả đã lưu?' : 'Replace saved results?',
          replacing.map((old) => testInfo(lang, old.testId).title).join(', ') +
            '\n' +
            (lang === 'vi'
              ? 'Lần lưu này sẽ thay cả số đo và ghi chú cũ của bài đã đo lại.'
              : 'This replaces the saved readings and notes for the repeated tests.'),
          [
            { text: t(lang, 'back'), style: 'cancel', onPress: () => resolve(false) },
            {
              text: lang === 'vi' ? 'Thay kết quả' : 'Replace',
              style: 'destructive',
              onPress: () => resolve(true),
            },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      );
      if (!approved) return false;
    }
    await commit((data) => {
      const items = attempts.map((entry) => {
        const patient = entry.patientId === null ? null : permittedPatient(data, entry.patientId);
        if (entry.patientId && !patient) throw new Error('Invalid patient.');
        return { ...entry, ownerUid: patient?.ownerUid ?? entry.ownerUid };
      });
      data.sessions = mergeRecordedSessions(data.sessions, items, replacing);
    });
    return true;
  }

  async function saveResult() {
    if (!uid || !draft || !pending || settings.demoMode || pending.savedId || writingResult.current)
      return;
    writingResult.current = true;
    const measured = enteredResult(pending);
    const session = buildPreview();
    if (!session) {
      writingResult.current = false;
      return;
    }
    const id = session.id;
    try {
      if (!(await storeAttempts([session]))) return;
      setPending({ ...measured, savedId: id });
      setBanner(t(lang, 'saved'));
      confirmSave();
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      writingResult.current = false;
    }
  }

  async function updateNote() {
    if (!uid || !pending?.savedId || settings.demoMode) return;
    const savedId = pending.savedId;
    await commit((data) => {
      const session = data.sessions.find((item) => item.id === savedId);
      if (
        session &&
        (session.ownerUid === uid ||
          (session.patientId && permittedPatient(data, session.patientId)))
      )
        session.clinicianNote = note;
    });
    setBanner(t(lang, 'saved'));
    confirmSave();
  }

  function buildPreview(): ExamSession | null {
    if (!uid || !draft || !pending) return null;
    if (pending.savedId) return sessions.find((item) => item.id === pending.savedId) ?? null;
    return toSession(enteredResult(pending), draft, uid, note);
  }

  function toSession(
    attempt: Pending,
    plan: Draft,
    accountId: string,
    clinicianNote: string,
  ): ExamSession {
    return {
      id: attempt.attemptId ?? newId(),
      patientId: plan.anonymous ? null : plan.patientId,
      ownerUid: accountId,
      testId: attempt.testId,
      createdAt: attempt.capturedAt ?? new Date().toISOString(),
      quality: attempt.quality,
      rows: attempt.rows,
      trace: attempt.trace,
      clinicianNote,
      deviceModel: deviceLabel(),
      durationMs: attempt.durationMs,
      fps: attempt.fps,
      npcCm: attempt.npcCm,
      normGroup: settings.normGroup,
      batteryId: plan.batteryId,
      calibration,
      signal: attempt.signal,
      issue: attempt.issue,
    };
  }

  async function exportPdf(action: 'print' | 'share', reportSessions?: readonly ExamSession[]) {
    const session = reportSessions?.[0] ?? buildPreview();
    if (
      !session ||
      !uid ||
      settings.demoMode ||
      pdfBusy ||
      !eligibleNativeResult(session) ||
      reportSessions?.some((entry) => !eligibleNativeResult(entry))
    )
      return;
    setPdfBusy(true);
    let temporaryPdf: string | undefined;
    try {
      const patient = patients.find((item) => item.id === session.patientId) ?? null;
      const html = reportHtml({
        profile,
        patient,
        session,
        lang,
        additionalSessions: reportSessions?.slice(1),
        disclaimer: `${t(lang, 'screening')} ${t(lang, 'normLegend')}`,
        logoDataUri: await clinicLogoDataUri(uid),
      });
      if (action === 'print') await Print.printAsync({ html });
      else {
        if (!(await Sharing.isAvailableAsync())) {
          setBanner(t(lang, 'shareFailed'));
          return;
        }
        const file = await Print.printToFileAsync({ html });
        temporaryPdf = file.uri;
        confirmSave();
        await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
      }
      await commit((data) =>
        audit(data, {
          at: new Date().toISOString(),
          uid,
          action: 'pdf',
          detail: session.testId,
        }),
      );
    } catch {
      setBanner(t(lang, 'pdfFailed'));
    } finally {
      await deleteRecordingFile(temporaryPdf);
      setPdfBusy(false);
    }
  }

  function repeatTest() {
    if (writingResult.current) return;
    if (draft?.batteryId && screen.id === 'report') {
      const attempt = buildPreview();
      if (attempt) rememberAttempt(attempt);
    }
    setPending(null);
    setCalibration(undefined);
    setTestCalibration(null);
    setNote('');
    setBanner(null);
    setScreen({ id: 'instructions' });
  }

  function nextTest(discard = false) {
    if (!draft || writingResult.current) return;
    if (!draft.batteryId && !discard && pending && !pending.savedId && !settings.demoMode) {
      Alert.alert(t(lang, 'notSaved'), t(lang, 'skipSave'), [
        { text: t(lang, 'back'), style: 'cancel' },
        { text: t(lang, 'skipSave'), onPress: () => nextTest(true) },
      ]);
      return;
    }
    setCalibration(undefined);
    setTestCalibration(null);
    const next = draft.index + 1;
    if (draft.batteryId) {
      const attempt = buildPreview();
      if (attempt) rememberAttempt(attempt);
    }
    setPending(null);
    setNote('');
    if (draft.retaking || next >= draft.tests.length) {
      if (draft.batteryId) {
        setDraft({ ...draft, retaking: false });
        setScreen({ id: 'battery-summary' });
        return;
      }
      setScreen(
        draft.patientId && !draft.anonymous
          ? { id: 'patient', patientId: draft.patientId }
          : { id: 'home' },
      );
      return;
    }
    setDraft({ ...draft, index: next });
    setScreen({ id: 'instructions' });
  }

  function currentBattery() {
    if (!draft || !uid || !draft.batteryId) return [];
    const batteryId = draft.batteryId;
    return orderedBattery(draft.tests, outcomes, (testId) => ({
      id: batteryId + '-' + testId,
      patientId: draft.anonymous ? null : draft.patientId,
      ownerUid: uid,
      testId,
      createdAt: draft.startedAt,
      quality: 'INVALID',
      issue: 'skipped',
      rows: [],
      trace: [],
      clinicianNote: '',
      deviceModel: deviceLabel(),
      durationMs: null,
      fps: null,
      npcCm: null,
      batteryId,
    }));
  }

  function retakeBatteryItem(testId: ClinicTestId) {
    if (!draft || writingResult.current) return;
    const index = draft.tests.indexOf(testId);
    if (index < 0) return;
    setDraft({ ...draft, index, retaking: true });
    repeatTest();
  }

  async function saveBattery() {
    const battery = currentBattery();
    if (
      settings.demoMode ||
      writingResult.current ||
      battery.length === 0 ||
      battery.every((entry) => entry.issue === 'skipped')
    )
      return;
    writingResult.current = true;
    setSavingBattery(true);
    try {
      if (!(await storeAttempts(battery))) return;
      setBanner(t(lang, 'saved'));
      confirmSave();
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      writingResult.current = false;
      setSavingBattery(false);
    }
  }

  function recordingReview() {
    if (!pending?.clip) return null;
    return showClip ? (
      <RecordingReview
        clip={pending.clip}
        lang={lang}
        onClose={() => {
          setShowClip(false);
          setPending((value) => (value ? { ...value, clip: undefined } : null));
        }}
      />
    ) : (
      <CameraButton
        title={t(lang, 'playRecording')}
        tone="secondary"
        onPress={() => setShowClip(true)}
      />
    );
  }

  const { patients, removed, sessions } = useRecordView(vault, uid, nowMs);
  const selected =
    !settings.demoMode &&
    (screen.id === 'patient' || screen.id === 'form' || screen.id === 'replay')
      ? patients.find((item) => item.id === screen.patientId)
      : undefined;
  const pinnedRecord = selected
    ? {
        name: selected.name,
        identifier: selected.externalId
          ? (vi ? 'Mã ' : 'ID ') + selected.externalId
          : (vi ? 'Sinh ' : 'Born ') + displayBirthDate(selected.birthDate, lang),
      }
    : undefined;
  const showFullName = compact || (selected?.name.length ?? 0) > 19;
  function patientOwner(patient: Patient) {
    const owner =
      role === 'admin' && patient.ownerUid !== uid
        ? vault.profiles.find((item) => item.uid === patient.ownerUid)
        : undefined;
    return (
      owner?.name ||
      owner?.email ||
      (role === 'admin' && patient.ownerUid !== uid ? (vi ? 'Chưa rõ' : 'Unknown') : undefined)
    );
  }
  function describePatient(patient: Patient, pinned = false) {
    return patientDescription(
      patient,
      lang,
      patientOwner(patient),
      pinned && !compact && patient.externalId.length <= 20,
    );
  }
  const currentTest = draft?.tests[draft.index] ?? null;
  const info = currentTest ? testInfo(lang, currentTest) : null;

  async function saveProfile() {
    if (!uid) return;
    await commit((data) => {
      const current = data.profiles.find((item) => item.uid === uid);
      if (!current) return;
      current.name = profileDraft.name.trim();
      current.specialty = profileDraft.specialty.trim();
      current.workplace = profileDraft.workplace.trim();
    });
    setBanner(t(lang, 'saved'));
    confirmSave();
  }

  async function chooseLogo() {
    if (!uid || logoBusy) return;
    setLogoBusy(true);
    try {
      const result = await pickAndSaveClinicLogo(uid);
      if (result === 'canceled') return;
      if (result === 'saved') {
        setLogoPreview(await clinicLogoDataUri(uid));
        setBanner(t(lang, 'logoSaved'));
        return;
      }
      const key = result === 'size' ? 'logoTooBig' : result === 'type' ? 'logoType' : 'logoFailed';
      setBanner(t(lang, key));
    } catch {
      setBanner(t(lang, 'logoFailed'));
    } finally {
      setLogoBusy(false);
    }
  }

  async function clearLogo() {
    if (!uid || logoBusy) return;
    setLogoBusy(true);
    try {
      await removeClinicLogo(uid);
      setLogoPreview(null);
      setBanner(t(lang, 'logoRemoved'));
    } catch {
      setBanner(t(lang, 'logoFailed'));
    } finally {
      setLogoBusy(false);
    }
  }

  async function changeRole(profileUid: string, nextRole: Role) {
    if (role !== 'admin') return;
    const changed = setRole(vault.profiles, profileUid, nextRole);
    if (changed.find((item) => item.uid === profileUid)?.role !== nextRole) {
      setBanner(t(lang, 'lastAdmin'));
      return;
    }
    await commit((data) => {
      data.profiles = setRole(data.profiles, profileUid, nextRole);
    });
  }

  const unavailable = vi
    ? 'Hồ sơ không còn khả dụng. Quay lại để chọn hồ sơ khác.'
    : 'Record unavailable. Go back to choose another record.';
  let title = '';
  let body = null;
  if (cameraCheck) {
    body = <SourceCheck key={uid} lang={lang} back={goBack} />;
  } else if (screen.id === 'tutorial') {
    title = t(lang, 'instructions');
    body = (
      <Guide
        lang={lang}
        lock={measurementNotice}
        expanded={expandedGuide}
        reveal={navigation.reveal}
        toggle={() => setExpandedGuide(!expandedGuide)}
        illustrate={(testId) => go({ id: 'guide-detail', testId }, 'guide-' + testId)}
      />
    );
  } else if (screen.id === 'guide-detail') {
    title = t(lang, 'instructions');
    body = (
      <GuideDetail
        test={screen.testId}
        lang={lang}
        lock={measurementNotice}
        browse={(testId) => {
          navigation.scroll.current?.scrollTo({ y: 0, animated: false });
          setScreen({ id: 'guide-detail', testId });
        }}
      />
    );
  } else if (screen.id === 'home') {
    body = (
      <View style={styles.stack}>
        {!compact && (
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>
              {settings.demoMode ? t(lang, 'training') : vi ? 'Phòng khám' : 'Clinic'}
            </Text>
            <Text style={styles.headline} accessibilityRole="header">
              {vi ? 'Bạn muốn làm gì?' : 'What would you like to do?'}
            </Text>
          </View>
        )}
        {compact && !canMeasure && (
          <LockedNotice testID="native-home-lock">{measurementNotice}</LockedNotice>
        )}
        {settings.demoMode && <Text style={styles.warn}>{t(lang, 'demoOn')}</Text>}
        {!settings.demoMode && (
          <HomeAction
            type="patient"
            featured
            testID="home-records"
            title={recordsTitle}
            detail={vi ? 'Xem danh sách và lịch sử' : 'Browse records and history'}
            onPress={() => {
              setQuery('');
              setExpandedPatient(null);
              go({ id: 'patients' }, 'home-records');
            }}
          />
        )}
        <HomeAction
          type={canMeasure ? 'anonymous' : 'camera'}
          featured
          testID="home-camera"
          title={canMeasure ? t(lang, 'anonymous') : sourceTitle}
          detail={
            canMeasure
              ? vi
                ? 'Bắt đầu không cần hồ sơ'
                : 'Start without a record'
              : vi
                ? 'Căn mắt hoặc kiểm tra kỹ thuật'
                : 'Align eyes or check the source'
          }
          onPress={() => (canMeasure ? openSetup(null, true) : openSource())}
        />
        {!compact && !canMeasure && (
          <LockedNotice testID="native-home-lock">{measurementNotice}</LockedNotice>
        )}
        <View style={styles.shortcuts}>
          <Shortcut
            title={t(lang, 'instructions')}
            testID="home-guide"
            onPress={() => {
              setExpandedGuide(false);
              go({ id: 'tutorial' }, 'home-guide');
            }}
          />
          {!settings.demoMode && (
            <Shortcut
              title={historyTitle}
              testID="home-history"
              onPress={() => go({ id: 'history' }, 'home-history')}
            />
          )}
        </View>
        <Text style={styles.disclaimer}>
          {vi
            ? 'Chỉ dùng hồ sơ giả. Không dùng để chẩn đoán.'
            : 'Fictional records only. Not for diagnosis.'}
        </Text>
      </View>
    );
  } else if (screen.id === 'history' && !settings.demoMode) {
    title = historyTitle;
    const history = sessionsFor(sessions, null);
    body = (
      <View style={styles.stack}>
        {canMeasure && settings.lastCalibration && (
          <Text style={styles.body}>
            {t(lang, 'calibrationRecorded')} {resultDate(settings.lastCalibration.recordedAt, lang)}
          </Text>
        )}
        {history.length === 0 ? (
          <Text style={styles.body}>{t(lang, 'emptyHistory')}</Text>
        ) : (
          <RowGroup>
            {history.map((session) => (
              <SessionLine
                key={session.id}
                session={session}
                lang={lang}
                onPress={() =>
                  go({ id: 'replay', sessionId: session.id, patientId: null }, session.id)
                }
              />
            ))}
          </RowGroup>
        )}
      </View>
    );
  } else if (screen.id === 'patients' && !settings.demoMode) {
    title = recordsTitle;
    body = (
      <View style={styles.stack}>
        <Records
          patients={patients}
          lang={lang}
          query={query}
          search={(value) => {
            auth.markActivity();
            setBanner(null);
            setQuery(value);
            setExpandedPatient(null);
          }}
          owner={patientOwner}
          expandedId={expandedPatient?.id ?? null}
          reveal={navigation.reveal}
          expand={(id) => {
            setBanner(null);
            if (!id && expandedPatient)
              navigation.scroll.current?.scrollTo({ y: expandedPatient.y, animated: false });
            setExpandedPatient(id ? { id, y: navigation.currentY() } : null);
          }}
          renderHistory={(patient) => {
            const history = sessionsFor(sessions, patient.id);
            if (!history.length) return <Text style={styles.body}>{t(lang, 'emptyHistory')}</Text>;
            return history.map((session) => (
              <SessionLine
                key={session.id}
                session={session}
                lang={lang}
                inline
                onPress={() =>
                  go({ id: 'replay', sessionId: session.id, patientId: patient.id }, session.id)
                }
              />
            ));
          }}
          select={(patient) => go({ id: 'patient', patientId: patient.id }, patient.id)}
          create={() => openForm(null)}
          showDeleted={() => {
            setNowMs(Date.now());
            go({ id: 'deleted' }, 'patient-deleted');
          }}
        />
        {!canMeasure && <LockedNotice>{measurementNotice}</LockedNotice>}
      </View>
    );
  } else if (screen.id === 'form' && !settings.demoMode) {
    const editing = screen.patientId;
    title = editing ? (vi ? 'Sửa hồ sơ' : 'Edit record') : vi ? 'Thêm hồ sơ' : 'Add record';
    body =
      editing && !selected ? (
        <Text style={styles.warn} accessibilityRole="alert">
          {unavailable}
        </Text>
      ) : (
        <View style={styles.stack} pointerEvents={writingForm ? 'none' : 'auto'}>
          {editing && (
            <Text style={styles.section} accessibilityRole="header">
              {title}
            </Text>
          )}
          <Field
            label={t(lang, 'patientName')}
            value={form.name}
            next={birthInput}
            inputRef={nameInput}
            error={formError === 'name' ? t(lang, 'needName') : undefined}
            onChangeText={(name) => {
              setForm({ ...form, name });
              if (formError === 'name') setFormError(null);
            }}
            testID="patient-name"
          />
          <Field
            label={t(lang, 'birth')}
            value={form.birthDate}
            inputRef={birthInput}
            error={formError === 'birthDate' ? t(lang, 'needBirth') : undefined}
            placeholder="1992-05-18"
            onChangeText={(birthDate) => {
              setForm({ ...form, birthDate });
              if (formError === 'birthDate') setFormError(null);
            }}
            testID="patient-birth"
          />
          <Pressable
            accessibilityRole="button"
            testID="patient-options"
            style={styles.optional}
            accessibilityState={{ expanded: optionalFields }}
            aria-expanded={optionalFields}
            onPress={() => {
              Keyboard.dismiss();
              setOptionalFields((value) => !value);
            }}
          >
            <Text style={[styles.shortcut, styles.flex]}>
              {vi ? 'Mã, giới tính và ghi chú' : 'Record ID, sex and notes'}
            </Text>
            {optionalFields ? (
              <ChevronUp size={20} color={clinicColors.primary} />
            ) : (
              <ChevronDown size={20} color={clinicColors.primary} />
            )}
          </Pressable>
          {optionalFields && (
            <>
              <Field
                label={t(lang, 'idOptional')}
                testID="patient-id"
                value={form.externalId}
                onChangeText={(externalId) => setForm({ ...form, externalId })}
              />
              <Text style={styles.label}>{t(lang, 'sex')}</Text>
              <View style={styles.row}>
                {(['female', 'male', 'other', 'unspecified'] as const).map((sex) => (
                  <Chip
                    key={sex}
                    label={sexLabel(lang, sex)}
                    active={form.sex === sex}
                    onPress={() => setForm({ ...form, sex })}
                  />
                ))}
              </View>
              <Field
                label={t(lang, 'notes')}
                testID="patient-notes"
                value={form.notes}
                multiline
                onChangeText={(notes) => setForm({ ...form, notes })}
              />
            </>
          )}
        </View>
      );
  } else if (screen.id === 'patient' && !settings.demoMode) {
    title = vi ? 'Chi tiết hồ sơ' : 'Record details';
    const patient = selected;
    const history = patient ? sessionsFor(sessions, patient.id) : [];
    body = !patient ? (
      <Text accessibilityRole="alert" style={styles.warn}>
        {unavailable}
      </Text>
    ) : (
      <View style={styles.stack}>
        <View style={styles.identity}>
          {showFullName && <Text style={styles.section}>{patient.name}</Text>}
          <Text style={styles.body}>{describePatient(patient, true)}</Text>
        </View>
        {patient.notes ? (
          <Text selectable style={styles.body}>
            {patient.notes}
          </Text>
        ) : null}
        {canMeasure ? (
          <CameraButton title={t(lang, 'startExam')} onPress={() => openSetup(patient.id, false)} />
        ) : (
          <LockedNotice>{measurementNotice}</LockedNotice>
        )}
        <CameraButton
          ref={navigation.restore?.row === 'patient-edit' ? navigation.destination : undefined}
          testID="patient-edit"
          disabled={writingForm}
          title={vi ? 'Sửa hồ sơ' : 'Edit record'}
          tone="clinic"
          onPress={() => openForm(patient)}
        />
        {canMeasure && history.some(eligibleNativeResult) && (
          <CameraButton
            title={t(lang, 'compare')}
            tone="secondary"
            onPress={() => setScreen({ id: 'compare', patientId: patient.id })}
          />
        )}
        <Text style={styles.section} accessibilityRole="header">
          {t(lang, 'history')}
        </Text>
        {history.length === 0 ? (
          <Text style={styles.body}>{t(lang, 'emptyHistory')}</Text>
        ) : (
          <RowGroup>
            {history.map((session) => (
              <SessionLine
                key={session.id}
                session={session}
                lang={lang}
                onPress={() =>
                  go({ id: 'replay', sessionId: session.id, patientId: patient.id }, session.id)
                }
              />
            ))}
          </RowGroup>
        )}
        {!armedDelete ? (
          <Pressable
            accessibilityRole="button"
            testID="patient-remove"
            style={styles.remove}
            onPress={() => setArmedDelete(true)}
          >
            <Text style={styles.removeLabel}>{vi ? 'Xóa hồ sơ' : 'Delete record'}</Text>
          </Pressable>
        ) : (
          <View style={styles.stack}>
            <Text accessibilityRole="alert" style={styles.warn}>
              {patient.name} · {describePatient(patient)}
              {'\n'}
              {t(lang, 'confirmDelete')}
            </Text>
            <CameraButton
              testID="patient-cancel"
              disabled={writingForm}
              title={vi ? 'Hủy' : 'Cancel'}
              tone="secondary"
              onPress={() => setArmedDelete(false)}
            />
            <CameraButton
              testID="patient-confirm"
              disabled={writingForm}
              title={t(lang, 'yesDelete')}
              tone="danger"
              onPress={() => void changeDeletion(patient.id, false)}
            />
          </View>
        )}
      </View>
    );
  } else if (screen.id === 'deleted' && !settings.demoMode) {
    title = vi ? 'Hồ sơ đã xóa' : 'Deleted records';
    body = (
      <View style={styles.stack}>
        {removed.length === 0 && (
          <Text style={styles.body}>{vi ? 'Không có hồ sơ đã xóa.' : 'No deleted records.'}</Text>
        )}
        {removed.map((patient) => (
          <View key={patient.id} style={styles.card}>
            <Text style={styles.cardTitle}>{patient.name}</Text>
            <Text style={styles.body}>{describePatient(patient)}</Text>
            <Text style={styles.body}>
              {fill(t(lang, 'daysLeft'), String(daysLeft(patient, nowMs)))}
            </Text>
            <CameraButton
              title={t(lang, 'restore')}
              testID="patient-restore"
              disabled={writingForm}
              accessibilityLabel={[t(lang, 'restore'), patient.name, describePatient(patient)].join(
                ', ',
              )}
              tone="secondary"
              onPress={() => void changeDeletion(patient.id, true)}
            />
          </View>
        ))}
      </View>
    );
  } else if (screen.id === 'setup') {
    body = (
      <View style={styles.stack}>
        <Text style={styles.title}>{t(lang, 'tests')}</Text>
        <Text style={styles.body}>{t(lang, 'durationNote')}</Text>
        <Text style={styles.body}>{t(lang, 'limit120')}</Text>
        {settings.demoMode && <Text style={styles.warn}>{t(lang, 'demoOn')}</Text>}
        <HomeAction
          type="set"
          title={t(lang, 'battery')}
          detail={vi ? 'NPC được thực hiện riêng' : 'NPC is a separate protocol'}
          selected={picked.length === BATTERY.length && BATTERY.every((id) => picked.includes(id))}
          onPress={() => setPicked([...BATTERY])}
        />
        <Text style={styles.section}>{vi ? 'Chọn từng bài' : 'Individual tests'}</Text>
        <View style={{ gap: 9 }}>
          {TEST_ORDER.map((id) => (
            <TestTile
              key={id}
              lang={lang}
              test={id}
              selected={picked.includes(id)}
              onPress={() =>
                setPicked((current) => {
                  if (id === 'npc') return current.includes(id) ? [] : ['npc'];
                  const next = current.includes(id)
                    ? current.filter((item) => item !== id)
                    : [...current, id];
                  return BATTERY.filter((item) => next.includes(item));
                })
              }
            />
          ))}
        </View>
      </View>
    );
  } else if (screen.id === 'instructions' && info && currentTest) {
    body = (
      <View style={styles.stack}>
        <Text style={styles.title}>{info.title}</Text>
        <TargetSketch key={currentTest} test={currentTest} lang={lang} label={info.look} />
        {draft && draft.tests.length > 1 && (
          <Text style={styles.body}>
            {draft.index + 1}/{draft.tests.length}
          </Text>
        )}
        <Text style={styles.body}>{info.steps}</Text>
        <Text style={styles.body}>{info.look}</Text>
        <CameraButton
          title={lang === 'vi' ? 'Bắt đầu căn mắt' : 'Start eye alignment'}
          onPress={() => beginCalibration()}
        />
        {!settings.demoMode && (
          <CameraButton
            title={lang === 'vi' ? 'Hiệu chỉnh đầy đủ' : 'Full calibration'}
            tone="secondary"
            onPress={() => beginCalibration(true)}
          />
        )}
        {draft?.batteryId && !draft.retaking && (
          <CameraButton
            title={lang === 'vi' ? 'Bỏ qua bài này' : 'Skip this test'}
            tone="secondary"
            onPress={() => nextTest(true)}
          />
        )}
        <CameraButton
          title={t(lang, 'back')}
          tone="secondary"
          onPress={() =>
            setScreen(
              draft?.retaking
                ? { id: 'battery-summary' }
                : {
                    id: 'setup',
                    patientId: draft?.patientId ?? null,
                    anonymous: draft?.anonymous ?? false,
                  },
            )
          }
        />
      </View>
    );
  } else if (screen.id === 'calibrate') {
    body = (
      <View style={styles.flex}>
        <CameraButton
          title={t(lang, 'back')}
          tone="secondary"
          onPress={() => {
            setBanner(
              calibrationReturn === 'home'
                ? null
                : advanceAfterCalibration
                  ? t(lang, 'calibrationRecorded')
                  : null,
            );
            setAdvanceAfterCalibration(false);
            setScreen({ id: calibrationReturn });
          }}
        />
        {canMeasure && advanceAfterCalibration && (
          <CameraButton
            title={t(lang, 'resumeTest')}
            onPress={() => {
              const testId = draft?.tests[draft.index];
              if (!testId) return;
              setAdvanceAfterCalibration(false);
              setBanner(null);
              setScreen({ id: isCore(testId) ? 'run' : 'extended' });
            }}
          />
        )}
        <CalibrationScreen
          lang={calibrationReturn === 'home' ? undefined : lang}
          fullClinical={technicalCalibration && calibrationReturn === 'instructions'}
          diagnostics={role === 'admin'}
          onClinicalComplete={
            calibrationReturn === 'home'
              ? undefined
              : async (observation, result) => {
                  if (!canMeasure) return;
                  if (!settings.demoMode) await patchSettings({ lastCalibration: observation });
                  setCalibration(observation);
                  setTestCalibration(result?.verdict === 'VALID' ? result : null);
                  setAdvanceAfterCalibration(true);
                }
          }
        />
      </View>
    );
  } else if (screen.id === 'run' && currentTest && isCore(currentTest)) {
    body = (
      <View style={styles.flex}>
        <CameraButton
          title={t(lang, 'back')}
          tone="secondary"
          onPress={() => setScreen({ id: 'instructions' })}
        />
        <StimulusScreen
          fixedTestId={currentTest}
          clinicMode
          discardRecording
          keepReview={!settings.demoMode}
          testCalibration={testCalibration}
          lang={lang}
          onComplete={onEyeComplete}
          onAnalysisFailure={onAnalysisFailure}
          diagnostics={role === 'admin'}
        />
      </View>
    );
  } else if (screen.id === 'extended' && currentTest) {
    body = (
      <ExtendedRun
        testId={currentTest}
        lang={lang}
        group={settings.normGroup}
        testCalibration={testCalibration}
        keepReview={!settings.demoMode}
        onDone={onExtended}
        diagnostics={role === 'admin'}
        onBack={() => setScreen({ id: 'instructions' })}
      />
    );
  } else if (screen.id === 'report' && pending) {
    const session = buildPreview();
    const retained = !!(session?.batteryId && keepPrevious(outcomes[session.testId], session));
    const rulerRequired =
      pending.testId === 'npc' &&
      pending.quality !== 'INVALID' &&
      !pending.savedId &&
      parseNpcCm(npcInput) === null;
    const patient = patients.find((item) => item.id === session?.patientId);
    body = (
      <View style={styles.stack}>
        {session && <ResultDetails session={session} lang={lang} patientName={patient?.name} />}
        {pending.notice && <Text style={styles.warn}>{pending.notice}</Text>}
        {retained && <Text style={styles.warn}>{previousKept}</Text>}
        {recordingReview()}
        {role === 'admin' && pending.eyeDiagnostics && (
          <EyeSignalDetails audit={pending.eyeDiagnostics} lang={lang} />
        )}
        {!settings.demoMode && (
          <>
            {pending.testId === 'npc' && pending.quality !== 'INVALID' && !pending.savedId && (
              <Field
                label={t(lang, 'npcCm')}
                value={npcInput}
                onChangeText={setNpcInput}
                keyboardType="decimal-pad"
              />
            )}
            {rulerRequired && (
              <Text style={styles.warn}>
                {lang === 'vi'
                  ? 'Nhập số đo thước từ 0 đến 40 cm trước khi lưu hoặc xuất PDF.'
                  : 'Enter a ruler reading from 0 to 40 cm to save or export.'}
              </Text>
            )}
            {!retained && (
              <Field label={t(lang, 'note')} value={note} multiline onChangeText={setNote} />
            )}
            {!pending.savedId ? (
              <CameraButton
                title={t(lang, 'saveResult')}
                disabled={rulerRequired || retained}
                onPress={() => void saveResult()}
              />
            ) : (
              <CameraButton
                title={t(lang, 'updateNote')}
                tone="secondary"
                onPress={() => void updateNote()}
              />
            )}
            <Text style={styles.body}>{t(lang, pending.savedId ? 'saved' : 'notSaved')}</Text>
            <CameraButton
              title={pdfBusy ? t(lang, 'makingPdf') : t(lang, 'pdf')}
              tone="secondary"
              disabled={pdfBusy || rulerRequired || retained}
              onPress={() => void exportPdf('print')}
            />
            <CameraButton
              title={t(lang, 'share')}
              tone="secondary"
              disabled={pdfBusy || rulerRequired || retained}
              onPress={() => void exportPdf('share')}
            />
          </>
        )}
        {settings.demoMode && <Text style={styles.body}>{t(lang, 'demoOn')}</Text>}
        <CameraButton title={t(lang, 'repeat')} tone="secondary" onPress={repeatTest} />
        <CameraButton
          title={
            draft && !draft.retaking && draft.index + 1 < draft.tests.length
              ? t(lang, 'nextTest')
              : draft?.batteryId
                ? t(lang, 'finishBattery')
                : t(lang, 'done')
          }
          onPress={() => nextTest()}
        />
      </View>
    );
  } else if (screen.id === 'battery-summary' && draft) {
    const battery = currentBattery();
    const allSaved = battery.every((entry) => sessions.some((session) => session.id === entry.id));
    const hasCompleted = battery.some((entry) => entry.issue !== 'skipped');
    body = (
      <View style={styles.stack}>
        <Text style={styles.title}>{t(lang, 'finishBattery')}</Text>
        {settings.demoMode && <Text style={styles.body}>{t(lang, 'demoOn')}</Text>}
        {battery.map((session) => (
          <View key={session.testId} style={styles.card}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setScreen({ id: 'battery-item', testId: session.testId })}
            >
              <Text style={styles.cardTitle}>{testInfo(lang, session.testId).title}</Text>
              <Text style={styles.body}>{batteryItemSummary(lang, session)}</Text>
            </Pressable>
            <CameraButton
              title={t(lang, 'repeat')}
              tone="secondary"
              disabled={savingBattery || pdfBusy}
              onPress={() => retakeBatteryItem(session.testId)}
            />
          </View>
        ))}
        {!settings.demoMode && hasCompleted && (
          <>
            {!allSaved && (
              <CameraButton
                title={lang === 'vi' ? 'Lưu bộ đo' : 'Save test set'}
                disabled={savingBattery}
                onPress={() => void saveBattery()}
              />
            )}
            <CameraButton
              title={t(lang, 'pdf')}
              disabled={pdfBusy}
              onPress={() => void exportPdf('print', battery)}
            />
            <CameraButton
              title={t(lang, 'share')}
              tone="secondary"
              disabled={pdfBusy}
              onPress={() => void exportPdf('share', battery)}
            />
          </>
        )}
        <CameraButton
          title={t(lang, 'done')}
          tone="secondary"
          disabled={savingBattery || pdfBusy}
          onPress={() => {
            setPending(null);
            setOutcomes({});
            setDraft(null);
            setScreen(
              draft.patientId ? { id: 'patient', patientId: draft.patientId } : { id: 'home' },
            );
          }}
        />
      </View>
    );
  } else if (screen.id === 'battery-item') {
    const session = currentBattery().find((entry) => entry.testId === screen.testId);
    const patient = patients.find((item) => item.id === session?.patientId);
    body = (
      <View style={styles.stack}>
        {session && <ResultDetails session={session} lang={lang} patientName={patient?.name} />}
        {pending?.testId === screen.testId && recordingReview()}
        {role === 'admin' && pending?.testId === screen.testId && pending.eyeDiagnostics && (
          <EyeSignalDetails audit={pending.eyeDiagnostics} lang={lang} />
        )}
        {session &&
          !settings.demoMode &&
          session.issue !== 'skipped' &&
          !sessions.some((entry) => entry.id === session.id) && (
            <Field
              label={t(lang, 'note')}
              value={session.clinicianNote}
              multiline
              onChangeText={(clinicianNote) => {
                setOutcomes((current) => ({
                  ...current,
                  [session.testId]: { ...session, clinicianNote },
                }));
              }}
            />
          )}
        <CameraButton title={t(lang, 'repeat')} onPress={() => retakeBatteryItem(screen.testId)} />
        <CameraButton
          title={t(lang, 'back')}
          tone="secondary"
          onPress={() => setScreen({ id: 'battery-summary' })}
        />
      </View>
    );
  } else if (screen.id === 'compare') {
    const history = sessionsFor(sessions, screen.patientId).filter(eligibleNativeResult);
    const ids = TEST_ORDER.filter((id) => history.some((session) => session.testId === id));
    body = (
      <View style={styles.stack}>
        <Text style={styles.title}>{t(lang, 'compare')}</Text>
        {ids.length === 0 && <Text style={styles.body}>{t(lang, 'noCompare')}</Text>}
        {ids.map((id) => {
          const historyForTest = history.filter((session) => session.testId === id).reverse();
          const options = new Map<string, MetricRow>();
          const metricKey = (row: MetricRow) => [row.id, row.unit, row.label, row.source].join(':');
          for (const session of historyForTest) {
            for (const row of session.rows) {
              if (row.value.trim() && Number.isFinite(Number(row.value)))
                options.set(metricKey(row), row);
            }
          }
          const key = compareMetric[id] ?? options.keys().next().value;
          const values = historyForTest.flatMap((session) => {
            const row = session.rows.find((item) => metricKey(item) === key);
            if (!row || !row.value.trim() || !Number.isFinite(Number(row.value))) return [];
            return [
              { time: Date.parse(session.createdAt), value: Number(row.value), session, row },
            ];
          });
          return (
            <View key={id} style={styles.card}>
              <Text style={styles.cardTitle}>{testInfo(lang, id).title}</Text>
              <View style={styles.row}>
                {[...options].map(([itemKey, row]) => (
                  <Chip
                    key={itemKey}
                    active={key === itemKey}
                    label={resultMetricLabel(lang, row)}
                    onPress={() => setCompareMetric((previous) => ({ ...previous, [id]: itemKey }))}
                  />
                ))}
              </View>
              {values.length < 2 ? (
                <Text style={styles.body}>{t(lang, 'noCompare')}</Text>
              ) : (
                <TrendChart points={values} />
              )}
              {values.map(({ session, row }) => (
                <Text key={session.id} style={styles.body}>
                  {resultDate(session.createdAt, lang)}: {metricText(lang, row)}
                </Text>
              ))}
            </View>
          );
        })}
        <CameraButton
          title={t(lang, 'back')}
          tone="secondary"
          onPress={() => setScreen({ id: 'patient', patientId: screen.patientId })}
        />
      </View>
    );
  } else if (screen.id === 'replay' && !settings.demoMode) {
    title = screen.patientId === null ? historyTitle : t(lang, 'history');
    const session = sessions.find(
      (item) => item.id === screen.sessionId && item.patientId === screen.patientId,
    );
    const patient = patients.find((item) => item.id === session?.patientId);
    const battery = batteryResults(sessions, session?.batteryId);
    body = (
      <View style={styles.stack}>
        {session && !eligibleNativeResult(session) ? (
          <>
            <Text style={styles.title}>{testInfo(lang, session.testId).title}</Text>
            {patient && (
              <View style={styles.identity}>
                {showFullName && <Text style={styles.cardTitle}>{patient.name}</Text>}
                <Text style={styles.body}>{describePatient(patient, true)}</Text>
              </View>
            )}
            <Text style={styles.body}>{resultDate(session.createdAt, lang)}</Text>
            <Text style={styles.warn} testID="native-legacy">
              {vi
                ? 'Lượt cũ thiếu bằng chứng từng khung. Giữ nguyên hồ sơ và ghi chú. Đã ẩn chỉ số, biểu đồ và PDF.'
                : 'This earlier recording lacks per-frame evidence. The record and notes are preserved. Metrics, charts and PDF are unavailable.'}
            </Text>
            {!!session.clinicianNote && (
              <>
                <Text style={styles.section}>{t(lang, 'note')}</Text>
                <Text selectable style={styles.body}>
                  {session.clinicianNote}
                </Text>
              </>
            )}
          </>
        ) : session ? (
          <>
            <ResultDetails session={session} patientName={patient?.name} lang={lang} />
            {session.clinicianNote.length > 0 && (
              <Text style={styles.body}>
                {t(lang, 'note')}: {session.clinicianNote}
              </Text>
            )}
            <CameraButton
              title={t(lang, 'pdf')}
              tone="secondary"
              disabled={pdfBusy}
              onPress={() => void exportPdf('print', [session])}
            />
            <CameraButton
              title={t(lang, 'share')}
              tone="secondary"
              disabled={pdfBusy}
              onPress={() => void exportPdf('share', [session])}
            />
            {battery.length > 1 && battery.every(eligibleNativeResult) && (
              <CameraButton
                title={t(lang, 'finishBattery') + ' PDF'}
                tone="secondary"
                disabled={pdfBusy}
                onPress={() => void exportPdf('share', battery)}
              />
            )}
          </>
        ) : (
          <Text style={styles.warn} accessibilityRole="alert">
            {screen.patientId === null ? t(lang, 'noTrace') : unavailable}
          </Text>
        )}
      </View>
    );
  } else if (screen.id === 'audit') {
    title = t(lang, 'audit');
    const events = (
      role === 'admin' ? vault.audit : vault.audit.filter((event) => event.uid === uid)
    )
      .slice()
      .reverse();
    body = (
      <View style={styles.stack}>
        {events.length === 0 && <Text style={styles.body}>{t(lang, 'noAudit')}</Text>}
        {events.map((event, index) => (
          <Text key={`${event.at}-${event.action}-${index}`} style={styles.body}>
            {resultDate(event.at, lang)}, {auditLabel(event.action, lang)}
            {role === 'admin' && event.uid !== uid
              ? ', ' +
                (vault.profiles.find((profile) => profile.uid === event.uid)?.name ||
                  vault.profiles.find((profile) => profile.uid === event.uid)?.email ||
                  t(lang, 'clinician'))
              : ''}
          </Text>
        ))}
      </View>
    );
  } else if (screen.id === 'settings') {
    title = t(lang, 'settings');
    body = (
      <View style={styles.stack}>
        <View style={styles.identity}>
          <Text style={styles.cardTitle}>{profile?.name || email}</Text>
          {!!profile?.name && <Text style={styles.body}>{email}</Text>}
          <Text style={styles.caption}>{t(lang, role === 'admin' ? 'admin' : 'clinician')}</Text>
        </View>
        <RowGroup>
          <HomeAction
            type="account"
            testID="settings-account"
            grouped
            title={t(lang, 'clinicProfile')}
            onPress={() => {
              setProfileDraft({
                name: profile?.name ?? '',
                specialty: profile?.specialty ?? '',
                workplace: profile?.workplace ?? '',
              });
              go({ id: 'account' }, 'settings-account');
            }}
          />
          <HomeAction
            type="preferences"
            testID="settings-preferences"
            grouped
            title={preferencesTitle}
            detail={vi ? 'Ngôn ngữ, âm thanh, mốc sàng lọc' : 'Language, sound and norms'}
            onPress={() => go({ id: 'preferences' }, 'settings-preferences')}
          />
          <HomeAction
            type="privacy"
            testID="settings-privacy"
            grouped
            title={privacyTitle}
            onPress={() => go({ id: 'privacy' }, 'settings-privacy')}
          />
          {role === 'admin' && (
            <HomeAction
              type="roles"
              testID="settings-roles"
              grouped
              title={roleTitle}
              onPress={() => go({ id: 'roles' }, 'settings-roles')}
            />
          )}
        </RowGroup>
        <View style={styles.switchGroup}>
          <RowSwitch
            testID="settings-training"
            label={t(lang, 'training')}
            value={settings.demoMode}
            onChange={(demoMode) => void patchSettings({ demoMode })}
          />
          <Text style={styles.caption}>
            {vi
              ? 'Ẩn hồ sơ và lịch sử khi hướng dẫn. Đo vẫn khóa.'
              : 'Hide records and history while teaching. Measurement stays locked.'}
          </Text>
        </View>
        <RowGroup>
          {!canMeasure && (
            <HomeAction
              type="camera"
              grouped
              title={sourceTitle}
              testID="source-settings"
              onPress={openSource}
            />
          )}
          <HomeAction
            type="audit"
            grouped
            testID="settings-audit"
            title={t(lang, 'seeAudit')}
            onPress={() => go({ id: 'audit' }, 'settings-audit')}
          />
          <HomeAction
            type="feedback"
            grouped
            title={t(lang, 'feedback')}
            onPress={() => setFeedbackOpen(true)}
            testID="open-feedback"
          />
        </RowGroup>
        {feedbackOpen && uid && (
          <FeedbackDialog key={uid} uid={uid} lang={lang} onClose={() => setFeedbackOpen(false)} />
        )}
        {canMeasure && role === 'admin' && !settings.demoMode && (
          <CameraButton
            title={lang === 'vi' ? 'Công cụ hiệu chỉnh kỹ thuật' : 'Technical calibration tools'}
            tone="secondary"
            onPress={() => {
              setCalibrationReturn('home');
              setTechnicalCalibration(true);
              setAdvanceAfterCalibration(false);
              setScreen({ id: 'calibrate' });
            }}
          />
        )}
        {settings.wipeOnLogout && <Text style={styles.warn}>{t(lang, 'wipeHint')}</Text>}
        <CameraButton title={t(lang, 'signOut')} tone="secondary" onPress={() => void signOut()} />
      </View>
    );
  } else if (screen.id === 'account') {
    title = t(lang, 'clinicProfile');
    body = (
      <View style={styles.stack}>
        <Field
          label={t(lang, 'yourName')}
          value={profileDraft.name}
          onChangeText={(name) => setProfileDraft({ ...profileDraft, name })}
        />
        <Field
          label={t(lang, 'specialty')}
          value={profileDraft.specialty}
          onChangeText={(specialty) => setProfileDraft({ ...profileDraft, specialty })}
        />
        <Field
          label={t(lang, 'workplace')}
          value={profileDraft.workplace}
          onChangeText={(workplace) => setProfileDraft({ ...profileDraft, workplace })}
        />
        <Text style={styles.body}>{t(lang, 'logoNote')}</Text>
        {logoPreview && (
          <Image
            source={{ uri: logoPreview }}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel={t(lang, 'logoPick')}
          />
        )}
        <CameraButton
          title={t(lang, 'logoPick')}
          tone="secondary"
          disabled={logoBusy}
          onPress={() => void chooseLogo()}
        />
        {logoPreview && (
          <CameraButton
            title={t(lang, 'logoRemove')}
            tone="secondary"
            disabled={logoBusy}
            onPress={() => void clearLogo()}
          />
        )}
        <CameraButton
          testID="save-profile"
          title={t(lang, 'saveProfile')}
          onPress={() => void saveProfile()}
        />
      </View>
    );
  } else if (screen.id === 'roles' && role === 'admin') {
    title = roleTitle;
    body = (
      <View style={styles.stack}>
        {role === 'admin' &&
          vault.profiles.map((item) => (
            <View key={item.uid} style={styles.card}>
              <Text style={styles.cardTitle}>{item.email}</Text>
              <Text style={styles.body}>
                {item.role === 'admin' ? t(lang, 'admin') : t(lang, 'clinician')}
              </Text>
              {item.uid !== uid && (
                <View style={styles.row}>
                  <Chip
                    label={t(lang, 'admin')}
                    active={item.role === 'admin'}
                    onPress={() => void changeRole(item.uid, 'admin')}
                  />
                  <Chip
                    label={t(lang, 'clinician')}
                    active={item.role === 'clinician'}
                    onPress={() => void changeRole(item.uid, 'clinician')}
                  />
                </View>
              )}
            </View>
          ))}
      </View>
    );
  } else if (screen.id === 'preferences') {
    title = preferencesTitle;
    body = (
      <View style={styles.stack}>
        <Text style={styles.section}>{t(lang, 'language')}</Text>
        <View style={styles.row}>
          <Chip
            label="Tiếng Việt"
            active={lang === 'vi'}
            onPress={() => void patchSettings({ language: 'vi' })}
          />
          <Chip
            label="English"
            active={lang === 'en'}
            onPress={() => void patchSettings({ language: 'en' })}
          />
        </View>
        <Text style={styles.section}>{t(lang, 'norm')}</Text>
        <View style={styles.row}>
          <Chip
            label={t(lang, 'adult')}
            active={settings.normGroup === 'adult'}
            onPress={() => void patchSettings({ normGroup: 'adult' })}
          />
          <Chip
            label={t(lang, 'older')}
            active={settings.normGroup === 'older-adult'}
            onPress={() => void patchSettings({ normGroup: 'older-adult' })}
          />
        </View>
        <Text style={styles.body}>{t(lang, 'normLegend')}</Text>
        <RowSwitch
          label={vi ? 'Âm xác nhận khi lưu' : 'Save confirmation sound'}
          value={Boolean(settings.confirmationSound)}
          onChange={(confirmationSound) => void patchSettings({ confirmationSound })}
        />
      </View>
    );
  } else if (screen.id === 'privacy') {
    title = privacyTitle;
    body = (
      <View style={styles.stack}>
        <LocalNotice>{t(lang, 'nothingUploaded')}</LocalNotice>
        <RowSwitch
          label={t(lang, 'wipe')}
          value={settings.wipeOnLogout}
          onChange={(wipeOnLogout) => void patchSettings({ wipeOnLogout })}
        />
        <Text style={styles.body}>{t(lang, 'wipeHint')}</Text>
        <RowSwitch
          label={t(lang, 'sampleBackup')}
          value={settings.cloudBackup}
          onChange={(cloudBackup) => {
            if (!sampleBusy) {
              setSample(null);
              void patchSettings({ cloudBackup });
            }
          }}
        />
        <Text style={styles.body}>
          {settings.cloudBackup ? t(lang, 'cloudOn') : t(lang, 'cloudOff')}
        </Text>
        {settings.cloudBackup && (
          <>
            <CameraButton
              title={t(lang, 'sampleSave')}
              disabled={sampleBusy}
              onPress={() => void transferSample('save')}
            />
            <CameraButton
              title={t(lang, 'sampleRestore')}
              disabled={sampleBusy}
              onPress={() => void transferSample('restore')}
            />
            {sample && (
              <Text style={styles.body}>
                {t(lang, 'sampleResult')}: Pursuit {sample.pursuit / 100}, Saccade {sample.saccade}{' '}
                ms
              </Text>
            )}
          </>
        )}
        <Text style={styles.body}>
          {vi
            ? 'Sau khi đăng nhập, bạn có thể xem hồ sơ trên máy khi ngoại tuyến.'
            : 'After sign-in, records on this phone are available offline.'}
        </Text>
      </View>
    );
  }

  if (!uid) return null;
  if (!booted) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={cameraColors.primary} />
        <Text style={styles.body}>{t(lang, 'loading')}</Text>
      </View>
    );
  }
  if (locked) {
    return (
      <View style={styles.boot}>
        <Text style={styles.body}>{t(auth.language, 'vaultLocked')}</Text>
        <Text style={styles.body}>{t(auth.language, 'vaultRetryHint')}</Text>
        <CameraButton
          title={t(auth.language, 'vaultRetry')}
          onPress={() => {
            setBooted(false);
            setBootAttempt((value) => value + 1);
          }}
        />
        <CameraButton
          title={t(auth.language, 'signOut')}
          tone="secondary"
          onPress={() => void auth.logout()}
        />
      </View>
    );
  }

  // Camera checks stay independent of charts, account controls and biometric prompts.
  if (cameraCheck) return <View style={[styles.root, { paddingTop: topInset }]}>{body}</View>;
  const isForm =
    screen.id === 'form' && !settings.demoMode && (screen.patientId === null || !!selected);
  const longHeader = !pinnedRecord && compact && title.length > 12;
  return (
    <View
      style={[
        styles.root,
        [
          'home',
          'patient',
          'form',
          'history',
          'deleted',
          'replay',
          'tutorial',
          'guide-detail',
        ].includes(screen.id) && styles.home,
        screen.id === 'patients' && styles.whitePage,
      ]}
    >
      {childPage ? (
        <View style={styles.top}>
          <BackHeader
            record={pinnedRecord}
            title={longHeader ? t(lang, 'back') : title}
            label={t(lang, 'back')}
            onBack={goBack}
            disabled={writingForm}
          />
        </View>
      ) : (
        !fullScreen && (
          <View style={styles.bar}>
            <BrandIcon size={36} />
            <Text style={[styles.brand, styles.flex]} accessibilityLabel="Vestibular Screening Aid">
              {compact ? 'VSA' : 'Vestibular Screening Aid'}
            </Text>
            <Pressable
              ref={navigation.restore?.row === 'home-settings' ? navigation.destination : undefined}
              accessibilityRole="button"
              testID="home-settings"
              accessibilityLabel={t(lang, 'settings')}
              onPress={() => go({ id: 'settings' }, 'home-settings')}
              style={styles.iconButton}
            >
              <Settings size={21} color={clinicColors.primary} />
              {!compact && <Text style={styles.shortcut}>{t(lang, 'settings')}</Text>}
            </Pressable>
          </View>
        )
      )}
      {fullScreen ? (
        <View style={styles.flex}>{body}</View>
      ) : (
        <PageScroll key={screen.id} navigation={navigation} contentStyle={styles.content}>
          {longHeader && childPage && (
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
          )}
          {banner && (
            <Text
              accessibilityLiveRegion="polite"
              style={
                [t(lang, 'saved'), deletedNotice, restoredNotice].includes(banner)
                  ? styles.success
                  : styles.warn
              }
            >
              {banner}
            </Text>
          )}
          {body}
          {auth.biometricOfferVisible && screen.id === 'home' && (
            <View style={styles.offer}>
              <Text style={styles.cardTitle}>{t(lang, 'biometricTitle')}</Text>
              <CameraButton
                tone="clinic"
                title={t(lang, 'biometricYes')}
                onPress={() => void auth.enableBiometric()}
              />
              <CameraButton
                title={t(lang, 'biometricLater')}
                tone="secondary"
                onPress={() => void auth.dismissBiometricPrompt()}
              />
            </View>
          )}
        </PageScroll>
      )}
      {isForm && (
        <View style={styles.saveDock}>
          <CameraButton
            title={writingForm ? (vi ? 'Đang lưu…' : 'Saving…') : t(lang, 'save')}
            tone="clinic"
            disabled={writingForm}
            onPress={() => void saveForm(Date.now())}
            testID="patient-save"
          />
        </View>
      )}
      {canMeasure && screen.id === 'setup' && (
        <View style={styles.bottomActions}>
          <View style={{ flex: 1, minWidth: 104 }}>
            <CameraButton
              title={t(lang, 'back')}
              tone="secondary"
              onPress={() =>
                setScreen(
                  screen.patientId
                    ? { id: 'patient', patientId: screen.patientId }
                    : { id: 'home' },
                )
              }
            />
          </View>
          <View style={{ flex: 2, minWidth: 155 }}>
            <CameraButton
              title={t(lang, 'instructions') + (picked.length ? ' (' + picked.length + ')' : '')}
              disabled={picked.length === 0}
              onPress={beginInstructions}
            />
          </View>
        </View>
      )}
    </View>
  );
}

function Shortcut({
  title,
  testID,
  onPress,
}: {
  title: string;
  testID: string;
  onPress: () => void;
}) {
  const row = useReturnRow(testID);
  return (
    <Pressable
      ref={row}
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.linkTarget, pressed && styles.pressed]}
    >
      <Text style={styles.shortcut}>{title}</Text>
    </Pressable>
  );
}

function auditLabel(
  action: VaultData['audit'][number]['action'],
  lang: ClinicSettings['language'],
) {
  const labels = {
    login: ['Đăng nhập', 'Signed in'],
    logout: ['Đăng xuất', 'Signed out'],
    'patient-create': ['Tạo hồ sơ', 'Created patient'],
    'patient-edit': ['Sửa hồ sơ', 'Edited patient'],
    'patient-delete': ['Xóa hồ sơ', 'Deleted patient'],
    'patient-restore': ['Khôi phục hồ sơ', 'Restored patient'],
    test: ['Thực hiện bài đo', 'Recorded test'],
    pdf: ['Xuất báo cáo', 'Exported report'],
    wipe: ['Xóa dữ liệu tài khoản trên máy', 'Erased account data on this device'],
  };
  return labels[action]?.[lang === 'vi' ? 0 : 1] ?? action;
}

function ResultDetails({
  session,
  lang,
  patientName,
}: {
  session: ExamSession;
  lang: ClinicSettings['language'];
  patientName?: string;
}) {
  const flag = worstFlag(session.rows.map((row) => row.flag));
  const signal = signalLabel(lang, session);
  const rows = session.rows.filter(hasMetricValue);
  return (
    <View style={styles.stack}>
      <Text style={styles.title}>{testInfo(lang, session.testId).title}</Text>
      <Text style={styles.body}>{patientName ?? t(lang, 'anonymousPatient')}</Text>
      <Text style={styles.body}>{resultDate(session.createdAt, lang)}</Text>
      <Text style={[styles.body, { color: flagColor[qualityRank(session)] }]}>
        {signal ?? resultQuality(lang, session.quality)}
      </Text>
      <Text style={styles.body}>
        {[
          session.deviceModel,
          session.durationMs === null ? null : (session.durationMs / 1000).toFixed(1) + ' s',
          session.fps === null ? null : fileRateText(session.fps) + ' fps',
        ]
          .filter(Boolean)
          .join(', ')}
      </Text>
      {session.quality === 'INVALID' && (
        <Text style={styles.warn}>
          {lang === 'vi'
            ? 'Kiểm tra ánh sáng, căn mắt và làm lại trước khi xem chỉ số.'
            : 'Check lighting and eye alignment, then repeat the test.'}
        </Text>
      )}
      {rows.map((row) => (
        <View key={row.id} style={styles.card}>
          <Text style={styles.cardTitle}>{resultMetricLabel(lang, row)}</Text>
          <Text style={{ color: flagColor[row.flag], fontFamily: faces.bold, fontSize: 19 }}>
            {metricText(lang, row)}
            {row.flag === 'unscored' ? '' : ', ' + flagLabel(lang, row.flag)}
          </Text>
        </View>
      ))}
      <TraceChart traces={session.trace} testId={session.testId} lang={lang} />
      {Boolean(session.signal?.observedFrames) && rows.length === 0 ? (
        <Text style={styles.body}>
          {lang === 'vi'
            ? 'Đã có tín hiệu. Có thể ghi lại để lấy chỉ số của bài này.'
            : 'Eye signal was recorded. Repeat to obtain the test metrics.'}
        </Text>
      ) : null}
      {flag !== 'unscored' && <Text style={styles.body}>{readingFor(lang, flag)}</Text>}
    </View>
  );
}

function batteryItemSummary(lang: ClinicSettings['language'], session: ExamSession) {
  const metric = session.rows.find(hasMetricValue);
  return metric
    ? resultMetricLabel(lang, metric) + ': ' + metricText(lang, metric)
    : (signalLabel(lang, session) ?? resultQuality(lang, session.quality));
}

function SessionLine({
  inline = false,
  session,
  lang,
  onPress,
}: {
  inline?: boolean;
  session: ExamSession;
  lang: ClinicSettings['language'];
  onPress: () => void;
}) {
  const row = useReturnRow(session.id);
  return (
    <Pressable
      ref={row}
      testID="session-row"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.session,
        inline && styles.inlineSession,
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.cardTitle}>{testInfo(lang, session.testId).title}</Text>
      {eligibleNativeResult(session) ? (
        <Text style={{ color: flagColor[qualityRank(session)] }}>
          {resultDate(session.createdAt, lang)}, {batteryItemSummary(lang, session)}
        </Text>
      ) : (
        <Text style={styles.body}>
          {resultDate(session.createdAt, lang)} | {lang === 'vi' ? 'Chưa xác minh' : 'Unverified'}
        </Text>
      )}
      {inline && !!session.clinicianNote && (
        <Text style={styles.notePreview} numberOfLines={2}>
          {session.clinicianNote}
        </Text>
      )}
      {inline && (
        <Text style={styles.shortcut}>{lang === 'vi' ? 'Xem lượt này' : 'View this entry'}</Text>
      )}
    </Pressable>
  );
}

function RowSwitch({
  testID,
  label,
  value,
  onChange,
}: {
  testID?: string;
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityState={{ checked: value }}
      testID={testID}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={styles.switchRow}
    >
      <Text style={[styles.body, styles.flex]}>{label}</Text>
      <View
        accessible={false}
        pointerEvents="none"
        style={[styles.switchTrack, value && styles.switchOn]}
      >
        <View style={styles.switchKnob} />
      </View>
    </Pressable>
  );
}

const topInset = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 28) : 48;

const styles = StyleSheet.create({
  bottomActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 24,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: cameraColors.border,
  },
  root: { flex: 1, backgroundColor: cameraColors.background },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    backgroundColor: cameraColors.background,
  },
  brand: { fontFamily: faces.bold, fontSize: 14, color: clinicColors.ink },
  hero: { gap: 6, paddingVertical: 9 },
  eyebrow: { fontSize: 14, color: clinicColors.muted, fontFamily: faces.regular },
  headline: {
    fontSize: 27,
    lineHeight: 37,
    letterSpacing: -0.5,
    color: clinicColors.ink,
    fontFamily: faces.bold,
  },
  home: { backgroundColor: clinicColors.background },
  whitePage: { backgroundColor: 'white' },
  shortcuts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-around',
    columnGap: 12,
  },
  linkTarget: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 4 },
  shortcut: { fontFamily: faces.semi, color: clinicColors.primary, fontSize: 14, lineHeight: 21 },
  disclaimer: {
    color: clinicColors.muted,
    fontFamily: faces.regular,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  optional: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    minHeight: 48,
    paddingVertical: 8,
  },
  saveDock: {
    borderTopWidth: 1,
    borderColor: clinicColors.border,
    backgroundColor: 'white',
    paddingHorizontal: 16,
    paddingVertical: 5,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 620,
  },
  inlineSession: { padding: 10, borderRadius: 12, backgroundColor: clinicColors.background },
  notePreview: { fontSize: 14, lineHeight: 21, fontFamily: faces.regular, color: clinicColors.ink },
  pressed: { opacity: 0.7 },
  success: {
    padding: 12,
    color: cameraColors.primary,
    backgroundColor: cameraColors.soft,
    fontFamily: faces.semi,
  },
  bar: {
    paddingTop: topInset + 4,
    paddingBottom: 5,
    paddingHorizontal: 14,
    backgroundColor: 'white',
    borderBottomWidth: 1,
    borderBottomColor: clinicColors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  iconButton: {
    flexDirection: 'row',
    gap: 5,
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  top: { backgroundColor: 'white', paddingTop: topInset },
  caption: { fontFamily: faces.regular, color: cameraColors.muted, fontSize: 13, lineHeight: 20 },
  identity: { gap: 5 },
  session: { padding: 16, minHeight: 64, gap: 6, backgroundColor: 'white' },
  remove: { minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: 10 },
  removeLabel: { fontFamily: faces.semi, color: cameraColors.danger, fontSize: 15 },
  label: { fontFamily: faces.semi, color: clinicColors.ink, fontSize: 14 },
  switchGroup: {
    paddingHorizontal: 15,
    paddingBottom: 14,
    paddingTop: 5,
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: cameraColors.border,
  },
  offer: {
    marginTop: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: clinicColors.soft,
    gap: 8,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 54,
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
  },
  flex: { flex: 1 },
  stack: { gap: 12 },
  title: { fontFamily: faces.bold, fontSize: 27, lineHeight: 38, color: clinicColors.ink },
  section: { marginTop: 9, color: clinicColors.ink, fontSize: 18, fontFamily: faces.bold },
  body: { fontFamily: faces.regular, color: clinicColors.muted, fontSize: 15, lineHeight: 23 },
  warn: { fontFamily: faces.semi, color: cameraColors.danger, fontSize: 15, lineHeight: 22 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 17,
    padding: 16,
    gap: 7,
    borderWidth: 1,
    borderColor: clinicColors.border,
  },
  cardTitle: { color: clinicColors.ink, fontSize: 16, fontFamily: faces.semi },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  logo: {
    width: 180,
    height: 64,
    backgroundColor: '#FFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: cameraColors.border,
  },
  switchTrack: {
    width: 46,
    height: 26,
    padding: 3,
    borderRadius: 13,
    backgroundColor: '#657D81',
    alignItems: 'flex-start',
  },
  switchOn: { backgroundColor: cameraColors.primary, alignItems: 'flex-end' },
  switchKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFF' },
  switchRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  track: { height: 8, backgroundColor: cameraColors.soft, borderRadius: 4, marginBottom: 6 },
  meter: { height: 8, borderRadius: 4 },
});
