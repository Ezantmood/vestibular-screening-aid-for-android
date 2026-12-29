import { hasPairedEyes } from '../../clinic/trace';
import { fileRateText } from '../../camera/fileRate';
import {
  eligibleNativeResult,
  canReviewNative,
  nativeTrialSource,
  trialLegend,
  trialEvidence,
  trialEyes,
  trialReason,
  requiresNativeMeasurement,
} from '../../clinic/nativeMeasurement';
import SourceCheck from './SourceCheck';
import { useClinicSounds } from './useClinicSounds';
import { ReducedMotion, useSystemMotionPreference, Reveal } from './motion';
import { SettingsHome, Preferences, type SettingsChild } from './Settings';
import { PrivacySettings } from './PrivacySettings';
import { AccountSettings } from './AccountSettings';
import { ActivityLog, Roles } from './TeamSettings';
import { Settings } from 'lucide-react-native';
import { clinicColors } from './clinicTheme';
import {
  BackHeader,
  BrandIcon,
  HeaderBar,
  HomeAction,
  LockedNotice,
  TestTile,
  faces,
} from './Visual';
import { Guide, GuideDetail } from './Guide';
import { Records, patientDescription } from './Records';
import { RecordEditor } from './RecordEditor';
import { RecordDetails, DeletedRecords, RecordNotice } from './RecordDetails';
import {
  RecordHistory,
  InlineHistory,
  EarlierVisit,
  initialHistory,
  dateText,
} from './RecordHistory';
import { Note } from './SettingControls';
import {
  displayBirthDate,
  noteTarget,
  sameRecord,
  RecordChanged,
  type PatientDraft,
} from '../../clinic/androidRecords';
import { PageScroll, useAndroidBack, useReturnRow, useScreenTrail } from './navigation';
import FeedbackPage from './FeedbackPage';
import type { EyeDiagnostics } from '../../eyetracking/livePupils';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  Platform,
  Pressable,
  useWindowDimensions,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { FixedMode } from '../../camera/fixedModes';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useAuth } from '../../auth/AuthProvider';
import { AccessLoading } from '../auth/AccessFrame';
import { QuickSignInOffer, RecordsLocked } from '../auth/LocalAccess';
import {
  orderedBattery,
  savedTrialSet,
  keepPrevious,
  mergeRecordedSessions,
  type BatteryOutcomes,
} from '../../clinic/battery';
import { parseNpcCm } from '../../clinic/protocols';
import { flagLabel, readingFor, t, testInfo } from '../../clinic/copy';
import { clinicLogoDataUri, removeClinicLogo } from '../../clinic/logoFile';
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
import {
  deletedPatients,
  ensureProfile,
  isPurged,
  newId,
  ownedPatients,
  qualityRank,
  rowsFromEyeTest,
  searchPatients,
  sessionsFor,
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
  type VaultData,
} from '../../clinic/types';
import {
  readVault,
  audit,
  deleteRecordingFile,
  updateVault,
  wipeClinicalData,
} from '../../clinic/vault';
import { VisitCamera, type VisitEnd } from './VisitCamera';
import { canReuse } from '../../eyetracking/calibration/session';
import type { CalibrationContext, CalibrationResult } from '../../eyetracking/calibration/types';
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
        | SettingsChild
        | 'history'
        | 'source-check'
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
  alignmentAtCapture?: CalibrationObservation;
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
  nativeSource?: ExamSession['nativeSource'];
  savedId: string | null;
  capturedAt?: string;
  attemptId?: string;
  signal?: EyeSignalSummary;
  issue?: ResultIssue;
};
function deviceLabel(): string {
  return Platform.OS;
}

function isCore(id: ClinicTestId): id is MvpTestId {
  return id === 'smooth-pursuit' || id === 'horizontal-saccades';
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
  const guard = useRef<(() => boolean) | null>(null);
  const uid = auth.uid;
  const startedAt = auth.startedAtMs;
  const [vault, setVault] = useState<VaultData>(emptyVault);
  const [screen, setScreen] = useState<Screen>({ id: 'home' });
  const navigation = useScreenTrail<Screen>(screen, setScreen);
  const { reset: resetScreen } = navigation;
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 285 || height / fontScale < 485;
  const [historyQuery, setHistoryQuery] = useState('');
  const [trialFilter, setTrialFilter] = useState<'anonymous' | 'profile' | 'all'>('anonymous');
  const [historyView, setHistoryView] = useState(initialHistory);
  const [changedId, setChangedId] = useState<string | null>(null);
  const [writingForm, setWritingForm] = useState(false);
  const writingRecord = useRef(false);
  // Keep the editor and its pinned identity together until the user leaves a stale draft.
  const afterDraft = useRef<VaultData | null>(null);
  const signedIn = useRef(false);
  const [expandedPatient, setExpandedPatient] = useState<{
    id: string;
    y: number;
    visit?: string;
  } | null>(null);
  const [booted, setBooted] = useState(false);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [locked, setLocked] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ClinicTestId[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [outcomes, setOutcomes] = useState<BatteryOutcomes>({});
  const [savingResult, setSavingResult] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [npcInput, setNpcInput] = useState('');
  const [note, setNote] = useState('');
  const [banner, setBanner] = useState<string | null>(null);
  const [calibration, setCalibration] = useState<CalibrationObservation>();
  const [sessionId, setSessionId] = useState('');
  const [quick, setQuick] = useState(false);
  const [alignmentContext, setAlignmentContext] = useState<CalibrationContext>();
  const liveAttempt = useRef('');
  const [technicalCalibration, setTechnicalCalibration] = useState(false);
  const [attemptId, setAttemptId] = useState('');
  const [trialMode, setTrialMode] = useState<FixedMode>();
  const [testCalibration, setTestCalibration] = useState<CalibrationResult | null>(null);
  const [showClip, setShowClip] = useState(false);
  const [compareMetric, setCompareMetric] = useState<Record<string, string>>({});
  const [advanceAfterCalibration, setAdvanceAfterCalibration] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const writingResult = useRef(false);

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
          draftVault.settingsByUid[uid].demoMode = false;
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
      liveAttempt.current = '';
      signedIn.current = false;
    };
  }, [uid, auth.email, bootAttempt, startedAt, resetScreen]);

  const clipUri = ['report', 'battery-summary', 'battery-item'].includes(screen.id)
    ? pending?.clip?.uri
    : undefined;
  useEffect(() => {
    if (!clipUri) return;
    const discard = () => {
      setShowClip(false);
      setPending((value) => (value?.clip?.uri === clipUri ? { ...value, clip: undefined } : value));
    };
    const timer = setTimeout(discard, 120000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') discard();
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
      void deleteRecordingFile(clipUri);
    };
  }, [clipUri]);

  const profile = uid ? (vault.profiles.find((item) => item.uid === uid) ?? null) : null;
  const role: Role = profile?.role ?? 'clinician';
  const settings = (uid && vault.settingsByUid[uid]) || defaultSettings();
  const lang = settings.language;
  const vi = lang === 'vi';
  const canMeasure = !!uid && !!profile && !locked && booted;
  const measurementNotice = trialLegend(lang);
  const sourceTitle = vi ? 'Kiểm tra camera' : 'Camera check';
  const recordsTitle = vi ? 'Tìm hồ sơ' : 'Find records';
  const historyTitle = vi ? 'Lịch sử đo' : 'Test history';
  const cameraCheck =
    screen.id === 'source-check' || (!canMeasure && requiresNativeMeasurement(screen.id));
  const fullScreen = ['run', 'extended', 'calibrate'].includes(screen.id);
  const systemReduced = useSystemMotionPreference();
  const sounds = useClinicSounds(
    settings,
    !booted || locked || cameraCheck || fullScreen || !uid,
    screen.id === 'settings',
  );
  const confirmSave = () => sounds.play('confirmationSound');
  const scrollTop = () => navigation.scroll.current?.scrollTo({ y: 0, animated: false });
  const go = (next: Screen, row?: string) => {
    if (writingRecord.current) return;
    setBanner(null);
    setChangedId(null);
    if (next.id === 'history') setHistoryQuery('');
    if (next.id === 'history' || next.id === 'patient') setHistoryView(initialHistory);
    if (next.id === 'source-check' || requiresNativeMeasurement(next.id)) sounds.stop();
    else sounds.play('navigationSound');
    navigation.push(next, row);
  };
  const popScreen = () => {
    if (cameraCheck || fullScreen) sounds.stop();
    else sounds.play('navigationSound');
    if (screen.id === 'form') {
      Keyboard.dismiss();
      if (afterDraft.current) {
        setVault(afterDraft.current);
        afterDraft.current = null;
      }
    }
    setBanner(null);
    setChangedId(null);
    if (navigation.canGoBack) navigation.back();
    else resetScreen({ id: 'home' });
  };
  const goBack = () => {
    if (writingRecord.current || guard.current?.()) return;
    popScreen();
  };
  function openSource() {
    go({ id: 'source-check' }, screen.id === 'settings' ? 'source-settings' : 'home-camera');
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

  const childPage = navigation.canGoBack && !requiresNativeMeasurement(screen.id) && !cameraCheck;
  useAndroidBack(childPage && booted && !locked ? goBack : undefined);

  async function commit(change: (data: VaultData) => void): Promise<VaultData> {
    const data = await updateVault(change);
    setVault(data);
    return data;
  }

  function commitSettings(change: (data: VaultData) => void) {
    return commit((data) => {
      if (!signedIn.current || !uid || !data.profiles.some((p) => p.uid === uid))
        throw Error('Account changed');
      change(data);
    });
  }

  async function patchSettings(partial: Partial<ClinicSettings>) {
    if (!uid) throw Error('Account unavailable');
    await commitSettings((data) => {
      const current = data.settingsByUid[uid] ?? defaultSettings();
      data.settingsByUid[uid] = { ...current, ...partial };
    });
    if (partial.language && signedIn.current) auth.changeLanguage(partial.language);
  }

  async function signOut() {
    if (!uid) return;
    sounds.stop();
    if (settings.wipeOnLogout) {
      await wipeClinicalData(uid);
      // Never leave the just-erased records visible if the separate logo file fails.
      try {
        await removeClinicLogo(uid);
      } catch {
        await auth.logout('Đã xóa hồ sơ trên máy nhưng chưa xóa được logo.');
        return;
      }
    }
    await auth.logout();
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
    setChangedId(null);
    setBanner(
      vi
        ? 'Hồ sơ không còn khả dụng. Vui lòng chọn lại.'
        : 'Record unavailable. Please select again.',
    );
    setExpandedPatient(null);
    setQuery('');
    resetScreen({ id: 'home' });
    throw new Error('Record unavailable');
  }

  async function saveForm(initial: Patient | null, form: PatientDraft) {
    if (
      !uid ||
      screen.id !== 'form' ||
      settings.demoMode ||
      writingRecord.current ||
      screen.patientId !== (initial?.id ?? null)
    )
      return;
    const now = new Date().toISOString();
    const patientId = initial?.id ?? newId();
    writingRecord.current = true;
    setWritingForm(true);
    setBanner(null);
    try {
      await commit((data) => {
        if (initial) {
          const patient = permittedPatient(data, patientId);
          requireRecordAccess(data, !!patient);
          if (!sameRecord(patient, initial)) {
            afterDraft.current = data;
            throw new RecordChanged();
          }
          Object.assign(patient, form, { updatedAt: now });
        } else {
          requireRecordAccess(data, !data.patients.some((item) => item.id === patientId));
          data.patients.push({
            ...form,
            id: patientId,
            ownerUid: uid,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          });
        }
        audit(data, {
          at: now,
          uid,
          action: initial ? 'patient-edit' : 'patient-create',
          detail: patientId,
        });
      });
      if (!signedIn.current) return;
      if (initial) navigation.back();
      else {
        setQuery('');
        setExpandedPatient(null);
        setHistoryView(initialHistory);
        setScreen({ id: 'patient', patientId });
      }
      setBanner(t(lang, 'saved'));
      confirmSave();
    } finally {
      writingRecord.current = false;
      setWritingForm(false);
    }
  }

  async function changeDeletion(initial: Patient, restore: boolean) {
    if (!uid || settings.demoMode || writingRecord.current) return;
    const patientId = initial.id;
    const now = new Date().toISOString();
    writingRecord.current = true;
    setWritingForm(true);
    setBanner(null);
    try {
      await commit((data) => {
        const patient = permittedPatient(data, patientId, restore);
        requireRecordAccess(data, !!patient && (patient.deletedAt !== null) === restore);
        if (!sameRecord(patient, initial)) {
          setVault(data);
          setExpandedPatient(null);
          setChangedId(null);
          resetScreen({ id: 'home' });
          throw new RecordChanged();
        }
        patient.deletedAt = restore ? null : now;
        patient.updatedAt = now;
        audit(data, {
          at: now,
          uid,
          action: restore ? 'patient-restore' : 'patient-delete',
          detail: patientId,
        });
      });
      if (!signedIn.current) return;
      setExpandedPatient(null);
      setChangedId(patientId);
      if (!restore) navigation.back(true);
      else scrollTop();
      confirmSave();
    } catch (error) {
      if (error instanceof RecordChanged) {
        setBanner(
          vi ? 'Hồ sơ đã thay đổi. Mở lại để kiểm tra.' : 'This record changed. Reopen to review.',
        );
      } else setBanner(t(lang, 'failed'));
      scrollTop();
    } finally {
      writingRecord.current = false;
      setWritingForm(false);
    }
  }

  function openSetup(patientId: string | null, anonymous: boolean) {
    if (!canMeasure) return openSource();
    setPicked([]);
    liveAttempt.current = '';
    setAlignmentContext(undefined);
    setQuick(false);
    setDraft(null);
    setOutcomes({});
    setPending(null);
    setBanner(null);
    setCalibration(undefined);
    setTestCalibration(null);
    setTrialMode(undefined);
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
    // A return from instructions to setup ends the visit, even if all
    // selections are unchanged. Never attach a detached camera's map.
    liveAttempt.current = '';
    setAdvanceAfterCalibration(false);
    setTrialMode(undefined);
    setAlignmentContext(undefined);
    setCalibration(undefined);
    setTestCalibration(null);
    setQuick(false);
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

  const reusable = !!(testCalibration && trialMode && calibration && alignmentContext);
  function endCamera(reason: VisitEnd) {
    if (screen.id === 'calibrate' && !advanceAfterCalibration && !quick && reason === 'stop')
      return;
    liveAttempt.current = '';
    setTestCalibration(null);
    setAlignmentContext(undefined);
    setQuick(false);
    setAdvanceAfterCalibration(false);
    if (fullScreen) {
      setScreen({ id: 'instructions' });
    }
    if (reason !== 'stop')
      setBanner(
        reason === 'multiple'
          ? vi
            ? 'Có nhiều người trong khung. Chỉ để một người trước camera.'
            : 'Multiple faces. Keep one person in view.'
          : reason === 'expired'
            ? vi
              ? 'Hiệu chỉnh đã hết hạn.'
              : 'Alignment expired.'
            : vi
              ? 'Camera bị gián đoạn. Cần căn lại mắt.'
              : 'Camera interrupted. Align again.',
      );
  }
  function beginCalibration(technical = false, short = false) {
    if (!canMeasure || !draft?.tests[draft.index]) return;
    const id = newId();
    liveAttempt.current = id;
    setAttemptId(id);
    setBanner(null);
    setAdvanceAfterCalibration(false);
    const reuse =
      !technical &&
      !short &&
      reusable &&
      !!alignmentContext &&
      canReuse(testCalibration, alignmentContext, Date.now());
    setQuick(reuse);
    if (!reuse) {
      setSessionId(id);
      setCalibration(undefined);
      setTestCalibration(null);
      setAlignmentContext(undefined);
      setTrialMode(undefined);
    }
    setTechnicalCalibration(!short && (reuse || technical || !!draft.batteryId));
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
    if (
      !canMeasure ||
      !signedIn.current ||
      !attemptId ||
      liveAttempt.current !== attemptId ||
      !trialMode ||
      !calibration ||
      !draft ||
      draft.tests[draft.index] !== next.testId
    ) {
      if (next.clip) void deleteRecordingFile(next.clip.uri);
      return;
    }
    const source = { ...(next.nativeSource ?? nativeTrialSource(trialMode, [], false)) };
    if (!next.fps || !next.durationMs) source.limitation = 'timing';
    const npc = next.testId === 'npc';
    if (npc && !next.issue && (!source.analysedHz || !hasPairedEyes(next.trace)))
      source.limitation = 'two-eyes';
    if (!source.limitation && (!next.signal?.observedFrames || next.quality === 'INVALID'))
      source.limitation = 'signal';
    if (!source.limitation && !npc && !next.rows.some(hasMetricValue))
      source.limitation = 'alignment';
    const invalid =
      next.quality === 'INVALID' ||
      source.limitation === 'two-eyes' ||
      source.limitation === 'signal';
    next = {
      ...next,
      nativeSource: source,
      quality: invalid ? 'INVALID' : 'RECORDED',
      rows: invalid
        ? []
        : next.rows
            .filter((r) => !source.limitation || r.id === 'npc')
            .map((r) => ({ ...r, flag: 'unscored' })),
      trace: source.analysedHz ? next.trace : [],
    };
    setNpcInput(next.npcCm === null ? '' : String(next.npcCm));
    setNote('');
    setShowClip(false);
    liveAttempt.current = '';
    const attempt = {
      ...next,
      alignmentAtCapture: calibration,
      attemptId,
      capturedAt: new Date().toISOString(),
    };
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
        // A rejected clip never mounts, so it needs explicit cleanup.
        if (attempt.clip) void deleteRecordingFile(attempt.clip.uri);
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
      nativeSource?: ExamSession['nativeSource'];
      relative?: { rows: MetricRow[]; trace: EyeTrace[]; signal: EyeSignalSummary };
    },
  ) {
    const testId = draft?.tests[draft.index];
    if (!testId) {
      if (capture.clip) void deleteRecordingFile(capture.clip.uri);
      return;
    }
    const calibrated = rowsFromEyeTest(result, settings.normGroup);
    const hasCalibrated = !!testCalibration && calibrated.some(hasMetricValue);
    const relativeAllowed = !testCalibration;
    const observed = capture.relative?.signal;
    acceptResult({
      testId,
      quality: hasCalibrated
        ? result.status
        : relativeAllowed && observed?.observedFrames
          ? 'RECORDED'
          : 'INVALID',
      rows: hasCalibrated ? calibrated : relativeAllowed ? (capture.relative?.rows ?? []) : [],
      trace: hasCalibrated ? trace : relativeAllowed ? (capture.relative?.trace ?? []) : [],
      signal: observed,
      nativeSource: capture.nativeSource
        ? { ...capture.nativeSource, coordinates: testCalibration ? 'screen' : 'relative' }
        : undefined,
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
    if (result.testId !== 'npc' || result.quality === 'INVALID') return result;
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
    if (!canMeasure || !attempts.length || !attempts.every(canReviewNative)) return null;
    const saved = await commit((data) => {
      if (!signedIn.current || !uid || !data.profiles.some((p) => p.uid === uid))
        throw new Error('Signed out');
      const items = attempts.map((entry) => {
        const patient = entry.patientId === null ? null : permittedPatient(data, entry.patientId);
        if (entry.patientId && !patient) throw new Error('Invalid patient.');
        return { ...entry, ownerUid: patient?.ownerUid ?? entry.ownerUid };
      });
      data.sessions = mergeRecordedSessions(data.sessions, items);
    });
    return attempts.map((attempt) => {
      const entry = saved.sessions.find((s) => s.id === attempt.id);
      if (!entry || entry.clinicianNote !== attempt.clinicianNote) throw new RecordChanged();
      return entry;
    });
  }

  async function saveResult(print = false) {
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
    setSavingResult(true);
    try {
      const saved = await storeAttempts([session]);
      if (!saved) {
        setBanner(t(lang, 'failed'));
        return;
      }
      setPending({ ...measured, savedId: id });
      setTestCalibration(null);
      setAlignmentContext(undefined);
      setBanner(t(lang, 'saved'));
      confirmSave();
      if (print && signedIn.current) await exportPdf('print', saved);
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      writingResult.current = false;
      setSavingResult(false);
    }
  }

  async function updateNote() {
    if (!uid || !pending?.savedId || !draft || settings.demoMode || writingResult.current) return;
    const original = vault.sessions.find((session) => session.id === pending.savedId);
    if (
      !original ||
      original.patientId !== draft.patientId ||
      original.testId !== pending.testId ||
      !canReviewNative(original)
    ) {
      setBanner(t(lang, 'failed'));
      return;
    }
    writingResult.current = true;
    setSavingResult(true);
    try {
      await commit((data) => {
        const target = noteTarget(data, uid, original);
        if (!signedIn.current || !target || !canReviewNative(target)) throw new RecordChanged();
        target.clinicianNote = note;
      });
      if (!signedIn.current) return;
      setBanner(t(lang, 'saved'));
      confirmSave();
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      writingResult.current = false;
      setSavingResult(false);
    }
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
      trial: 'android-v1',
      nativeSource: attempt.nativeSource,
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
      batteryId: plan.batteryId,
      calibration: attempt.alignmentAtCapture,
      signal: attempt.signal,
      issue: attempt.issue,
    };
  }

  async function exportPdf(action: 'print' | 'share', reportSessions: readonly ExamSession[]) {
    const session = reportSessions[0];
    if (
      !session ||
      !uid ||
      settings.demoMode ||
      pdfBusy ||
      reportSessions.some((entry) => !canReviewNative(entry))
    )
      return;
    setPdfBusy(true);
    let temporaryPdf: string | undefined;
    try {
      const data = await readVault();
      const actor = data.profiles.find((p) => p.uid === uid);
      const patient = session.patientId
        ? (permittedPatient(data, session.patientId) ?? null)
        : null;
      if (
        !actor ||
        !signedIn.current ||
        (session.patientId !== null && !patient) ||
        (session.patientId === null && session.ownerUid !== uid)
      )
        throw new RecordChanged();
      const confirmed = reportSessions.map((entry) => {
        const saved = data.sessions.find((s) => s.id === entry.id);
        if (
          !saved ||
          !canReviewNative(saved) ||
          saved.testId !== entry.testId ||
          saved.patientId !== entry.patientId ||
          saved.ownerUid !== entry.ownerUid ||
          saved.batteryId !== entry.batteryId ||
          saved.createdAt !== entry.createdAt ||
          saved.clinicianNote !== entry.clinicianNote
        )
          throw new RecordChanged();
        return saved;
      });
      const html = reportHtml({
        profile: actor,
        patient,
        session: confirmed[0],
        lang,
        additionalSessions: confirmed.slice(1),
        disclaimer: `${t(lang, 'screening')} ${t(lang, 'normLegend')}`,
        logoDataUri: await clinicLogoDataUri(uid),
      });
      if (!signedIn.current) return;
      if (action === 'print') await Print.printAsync({ html });
      else {
        if (!(await Sharing.isAvailableAsync())) {
          setBanner(t(lang, 'shareFailed'));
          return;
        }
        const file = await Print.printToFileAsync({ html });
        temporaryPdf = file.uri;
        if (!signedIn.current) return;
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
    if (!reusable) {
      setTestCalibration(null);
      setAlignmentContext(undefined);
      setTrialMode(undefined);
    }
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
    if (!reusable) {
      setTestCalibration(null);
      setAlignmentContext(undefined);
      setTrialMode(undefined);
    }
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
      trial: 'android-v1',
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

  async function saveBattery(print = false) {
    const battery = currentBattery();
    if (
      settings.demoMode ||
      writingResult.current ||
      battery.length === 0 ||
      battery.every((entry) => entry.issue === 'skipped')
    )
      return;
    writingResult.current = true;
    setSavingResult(true);
    try {
      const saved = await storeAttempts(battery);
      if (!saved) {
        setBanner(t(lang, 'failed'));
        return;
      }
      setTestCalibration(null);
      setAlignmentContext(undefined);
      setBanner(t(lang, 'saved'));
      confirmSave();
      if (print && signedIn.current) await exportPdf('print', saved);
    } catch {
      setBanner(t(lang, 'failed'));
    } finally {
      writingResult.current = false;
      setSavingResult(false);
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
  const changed =
    changedId && (screen.id === 'patients' || screen.id === 'deleted')
      ? (removed.find((item) => item.id === changedId) ??
        patients.find((item) => item.id === changedId))
      : undefined;
  function openVisit(session: ExamSession) {
    go({ id: 'replay', sessionId: session.id, patientId: session.patientId }, session.id);
  }
  function identity(patient?: Patient) {
    return patient
      ? [patient.name, patient.externalId || displayBirthDate(patient.birthDate, lang)]
          .filter(Boolean)
          .join(' | ')
      : t(lang, 'anonymousPatient');
  }
  function visitIdentity(item: ExamSession) {
    return identity(patients.find((p) => p.id === item.patientId));
  }
  function visitList(history: ExamSession[], anonymous = false) {
    if (screen.id === 'history' && historyQuery.trim() && !history.length) {
      return (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {vi ? 'Không tìm thấy lượt phù hợp.' : 'No matching visits.'}
        </Text>
      );
    }
    return (
      <RecordHistory
        history={history}
        lang={lang}
        open={openVisit}
        view={historyView}
        change={setHistoryView}
        anonymous={anonymous}
        identify={screen.id === 'history' ? visitIdentity : undefined}
      />
    );
  }
  const currentTest = draft?.tests[draft.index] ?? null;
  const info = currentTest ? testInfo(lang, currentTest) : null;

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
        notice={measurementNotice}
        illustrate={(testId) => go({ id: 'guide-detail', testId }, 'guide-' + testId)}
      />
    );
  } else if (screen.id === 'guide-detail') {
    title = t(lang, 'instructions');
    body = (
      <GuideDetail
        test={screen.testId}
        lang={lang}
        notice={measurementNotice}
        browse={(testId) => {
          sounds.play('navigationSound');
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
          title={canMeasure ? (vi ? 'Đo thử ẩn danh' : 'Anonymous trial') : sourceTitle}
          detail={
            canMeasure
              ? vi
                ? 'Dùng camera thật, không cần hồ sơ'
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
            onPress={() => go({ id: 'tutorial' }, 'home-guide')}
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
    const term = historyQuery.trim().toLowerCase();
    const matchesCode = (item: ExamSession, code: string) =>
      !!item.trial && item.id.slice(-8).toLowerCase() === code;
    const isReference = (code: string) =>
      code.length === 8 && sessions.some((item) => matchesCode(item, code));
    const pdfFilter = isReference(term);
    const withRecords = sessions.filter((s) => s.patientId !== null && canReviewNative(s));
    const history =
      trialFilter === 'profile'
        ? withRecords
        : trialFilter === 'all'
          ? sessions.filter(canReviewNative)
          : sessionsFor(sessions, null);
    body = (
      <View style={styles.stack}>
        <View style={styles.row}>
          <Chip
            active={trialFilter === 'anonymous'}
            label={vi ? 'Ẩn danh' : 'Anonymous'}
            onPress={() => {
              setHistoryView(initialHistory);
              setTrialFilter('anonymous');
            }}
          />
          <Chip
            active={trialFilter === 'profile'}
            label={vi ? 'Có hồ sơ' : 'With record'}
            onPress={() => {
              setHistoryView(initialHistory);
              setTrialFilter('profile');
            }}
          />
          <Chip
            active={trialFilter === 'all'}
            label={vi ? 'Mọi lượt thử' : 'All trials'}
            onPress={() => {
              setHistoryView(initialHistory);
              setTrialFilter('all');
            }}
          />
        </View>
        {sessions.some((s) => s.trial) && (
          <Field
            label={vi ? 'Tìm trong lịch sử' : 'Search history'}
            placeholder={
              vi ? 'Tên bài, hồ sơ, ngày giờ hoặc mã PDF' : 'Test, record, date, time or PDF code'
            }
            testID="history-search"
            value={pdfFilter ? '' : historyQuery}
            onChangeText={(value) => {
              const code = value.trim().toLowerCase();
              if (isReference(code)) setTrialFilter('all');
              setHistoryQuery(value);
              setHistoryView(initialHistory);
            }}
          />
        )}
        {pdfFilter && (
          <CameraButton
            tone="secondary"
            testID="clear-reference"
            title={vi ? 'Bỏ lọc theo PDF' : 'Clear PDF filter'}
            onPress={() => {
              setHistoryQuery('');
              setHistoryView(initialHistory);
            }}
          />
        )}
        {visitList(
          term
            ? history.filter((item) =>
                pdfFilter
                  ? matchesCode(item, term)
                  : [
                      testInfo(lang, item.testId).title,
                      visitIdentity(item),
                      dateText(item, lang, true),
                    ].some((value) => value.toLowerCase().includes(term)),
              )
            : history,
          trialFilter === 'anonymous',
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
            setChangedId(null);
            setQuery(value);
            setExpandedPatient(null);
          }}
          owner={patientOwner}
          expandedId={expandedPatient?.id ?? null}
          reveal={navigation.reveal}
          expand={(id) => {
            sounds.play('navigationSound');
            setBanner(null);
            setChangedId(null);
            if (!id && expandedPatient)
              navigation.scroll.current?.scrollTo({ y: expandedPatient.y, animated: false });
            setExpandedPatient(id ? { id, y: navigation.currentY() } : null);
          }}
          renderHistory={(patient) => (
            <InlineHistory
              history={sessionsFor(sessions, patient.id)}
              lang={lang}
              open={openVisit}
              activeId={expandedPatient?.visit}
              change={(visit) => {
                if (expandedPatient?.id !== patient.id) return;
                setExpandedPatient({ ...expandedPatient, visit });
                sounds.play('navigationSound');
              }}
            />
          )}
          select={(patient) => go({ id: 'patient', patientId: patient.id }, patient.id)}
          create={() => openForm(null)}
          showDeleted={(openedAt) => {
            setNowMs(openedAt);
            go({ id: 'deleted' }, 'patient-deleted');
          }}
        />
        {!canMeasure && <LockedNotice>{measurementNotice}</LockedNotice>}
      </View>
    );
  } else if (screen.id === 'form' && !settings.demoMode) {
    title = screen.patientId
      ? vi
        ? 'Sửa hồ sơ'
        : 'Edit record'
      : vi
        ? 'Thêm hồ sơ'
        : 'Add record';
    if (screen.patientId && !selected) body = <Note kind="error">{unavailable}</Note>;
  } else if (screen.id === 'patient' && !settings.demoMode) {
    title = vi ? 'Chi tiết hồ sơ' : 'Record details';
    const patient = selected;
    const history = patient ? sessionsFor(sessions, patient.id) : [];
    body = !patient ? (
      <Note kind="error">{unavailable}</Note>
    ) : (
      <RecordDetails
        patient={patient}
        lang={lang}
        owner={patientOwner(patient)}
        busy={writingForm}
        guard={guard}
        edit={() => openForm(patient)}
        lock={canMeasure ? null : measurementNotice}
        onChange={changeDeletion}
      >
        {canMeasure && (
          <CameraButton
            title={vi ? 'Đo thử với hồ sơ này' : 'Start trial for this record'}
            onPress={() => openSetup(patient.id, false)}
          />
        )}
        {canMeasure && history.some(eligibleNativeResult) && (
          <CameraButton
            title={t(lang, 'compare')}
            tone="secondary"
            onPress={() => setScreen({ id: 'compare', patientId: patient.id })}
          />
        )}
        {visitList(history)}
      </RecordDetails>
    );
  } else if (screen.id === 'deleted' && !settings.demoMode) {
    title = vi ? 'Hồ sơ đã xóa' : 'Deleted records';
    body = (
      <DeletedRecords
        removed={removed}
        owner={patientOwner}
        lang={lang}
        now={nowMs}
        busy={writingForm}
        onChange={changeDeletion}
      />
    );
  } else if (screen.id === 'setup') {
    body = (
      <View style={styles.stack}>
        <Text style={styles.title} testID="trial-setup">
          {t(lang, 'tests')}
        </Text>
        <Text style={styles.body}>{identity(patients.find((p) => p.id === screen.patientId))}</Text>
        <Text style={styles.body}>{t(lang, 'durationNote')}</Text>
        <Text style={styles.body}>{measurementNotice}</Text>
        {settings.demoMode && <Text style={styles.warn}>{t(lang, 'demoOn')}</Text>}
        <HomeAction
          type="set"
          testID="trial-set"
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
        {draft && draft.tests.length > 1 && (
          <Text style={styles.body}>
            {draft.index + 1}/{draft.tests.length}
          </Text>
        )}
        <Text style={styles.body}>
          {currentTest === 'npc' ? info.steps + ' ' + info.look : info.look}
        </Text>
        <TargetSketch key={currentTest} test={currentTest} lang={lang} label={info.look} />
        <Text style={styles.body}>
          {vi
            ? 'Chỉ dùng hồ sơ giả. Tiếp tục là đồng ý ghi hình trên máy, không thu âm. Video tự xóa khi rời kết quả, chuyển ứng dụng hoặc sau 2 phút. Dừng nếu khó chịu.'
            : 'Fictional records only. Continuing allows silent local recording. The clip is deleted when you leave review, switch apps or after 2 minutes. Stop if uncomfortable.'}
        </Text>
        <Text style={styles.body}>
          {reusable
            ? vi
              ? 'Giữ nguyên tư thế. Kiểm tra 3 chấm trước khi đo.'
              : 'Stay in position for a three-dot check.'
            : draft?.batteryId
              ? vi
                ? 'Hiệu chỉnh 14 chấm một lần. Camera vẫn mở giữa các bài cho đến khi bạn đóng, lưu hoặc kết thúc phiên.'
                : 'Align at 14 dots once. The camera stays on between tests until you close it, save or end this session.'
              : vi
                ? 'Căn 9 chấm để đo thử tương đối hoặc chọn hiệu chỉnh đầy đủ. Nếu hiệu chỉnh đầy đủ đạt, camera vẫn mở để đo lại cho đến khi bạn đóng hoặc lưu.'
                : 'Align at nine dots for a relative trial or choose full calibration. After a successful full calibration the camera stays on for retakes until you close it or save.'}
        </Text>
        <CameraButton
          title={
            reusable
              ? vi
                ? 'Đồng ý và kiểm tra nhanh'
                : 'Agree and check alignment'
              : lang === 'vi'
                ? 'Đồng ý và căn mắt'
                : 'Agree and align eyes'
          }
          onPress={() => beginCalibration()}
        />
        {!settings.demoMode && (!draft?.batteryId || reusable) && (
          <CameraButton
            title={lang === 'vi' ? 'Hiệu chỉnh đầy đủ' : 'Full calibration'}
            tone="secondary"
            onPress={() => beginCalibration(true)}
          />
        )}
        {draft?.batteryId && !reusable && currentTest !== 'npc' && (
          <CameraButton
            title={vi ? 'Đo thử tương đối với 9 chấm' : 'Relative trial with 9 dots'}
            tone="secondary"
            onPress={() => beginCalibration(false, true)}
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
            setBanner(advanceAfterCalibration ? t(lang, 'calibrationRecorded') : null);
            setAdvanceAfterCalibration(false);
            setScreen({ id: 'instructions' });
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
        {attemptId && draft && (
          <Text style={styles.trial}>
            {(draft.anonymous
              ? t(lang, 'anonymousPatient')
              : patients.find((p) => p.id === draft.patientId)?.externalId ||
                patients.find((p) => p.id === draft.patientId)?.name) +
              ' | ' +
              (vi ? 'Đo thử' : 'Trial')}
          </Text>
        )}
        <CalibrationScreen
          lang={lang}
          fullClinical={technicalCalibration}
          requirePair={currentTest === 'npc'}
          quick={
            quick && testCalibration && calibration
              ? { model: testCalibration, observation: calibration }
              : undefined
          }
          onCheckFailed={() => {
            setQuick(false);
            setTestCalibration(null);
            setAlignmentContext(undefined);
            setCalibration(undefined);
          }}
          diagnostics={role === 'admin'}
          onClinicalComplete={async (observation, mode, result, context) => {
            if (!canMeasure || !signedIn.current || !attemptId || liveAttempt.current !== attemptId)
              return;
            setAlignmentContext(context);
            setQuick(false);
            setTrialMode(mode);
            setCalibration(observation);
            setTestCalibration(result?.verdict === 'VALID' ? result : null);
            setAdvanceAfterCalibration(true);
          }}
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
          alignmentContext={alignmentContext}
          alignmentStart={calibration ? Date.parse(calibration.recordedAt) : undefined}
          testCalibration={testCalibration}
          trialMode={trialMode}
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
        alignmentContext={alignmentContext}
        alignmentStart={calibration ? Date.parse(calibration.recordedAt) : undefined}
        testCalibration={testCalibration}
        trialMode={trialMode}
        keepReview={!settings.demoMode}
        onDone={onExtended}
        diagnostics={role === 'admin'}
        onBack={() => setScreen({ id: 'instructions' })}
      />
    );
  } else if (screen.id === 'report' && pending) {
    const session = buildPreview();
    const dirtyNote = !!pending.savedId && note !== session?.clinicianNote;
    const retained = !!(session?.batteryId && keepPrevious(outcomes[session.testId], session));
    const rulerRequired =
      pending.testId === 'npc' &&
      pending.quality !== 'INVALID' &&
      !pending.savedId &&
      parseNpcCm(npcInput) === null;
    const patient = patients.find((item) => item.id === session?.patientId);
    body = (
      <View style={styles.stack}>
        {session && (
          <ResultDetails
            session={session}
            lang={lang}
            key={session.id}
            patientName={identity(patient)}
            diagnostics={
              role === 'admin' && pending?.attemptId === session.id
                ? pending.eyeDiagnostics
                : undefined
            }
          />
        )}
        {pending.notice && <Text style={styles.warn}>{pending.notice}</Text>}
        {retained && <Text style={styles.warn}>{previousKept}</Text>}
        {recordingReview()}
        {!settings.demoMode && (
          <>
            {pending.testId === 'npc' && pending.quality !== 'INVALID' && !pending.savedId && (
              <Field
                label={t(lang, 'npcCm')}
                value={npcInput}
                editable={!savingResult}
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
              <Field
                label={t(lang, 'note')}
                value={note}
                multiline
                editable={!savingResult && !pdfBusy}
                onChangeText={(value) => {
                  setNote(value);
                  setBanner(null);
                }}
              />
            )}
            {!pending.savedId && !retained ? (
              <>
                <CameraButton
                  title={t(lang, 'saveResult')}
                  disabled={rulerRequired || savingResult}
                  onPress={() => void saveResult()}
                />
                <CameraButton
                  title={vi ? 'Lưu và xuất PDF' : 'Save and export PDF'}
                  tone="secondary"
                  disabled={rulerRequired || savingResult}
                  onPress={() => void saveResult(true)}
                />
              </>
            ) : dirtyNote ? (
              <CameraButton
                title={t(lang, 'updateNote')}
                disabled={savingResult}
                onPress={() => void updateNote()}
              />
            ) : pending.savedId && session ? (
              <PdfActions
                lang={lang}
                busy={pdfBusy || savingResult}
                onExport={(action) => void exportPdf(action, [session])}
              />
            ) : null}
          </>
        )}
        {settings.demoMode && <Text style={styles.body}>{t(lang, 'demoOn')}</Text>}
        <View style={styles.row}>
          <View style={styles.half}>
            <CameraButton
              title={t(lang, 'repeat')}
              disabled={savingResult || pdfBusy}
              tone="secondary"
              onPress={repeatTest}
            />
          </View>
          <View style={styles.half}>
            <CameraButton
              title={
                draft && !draft.retaking && draft.index + 1 < draft.tests.length
                  ? t(lang, 'nextTest')
                  : draft?.batteryId
                    ? t(lang, 'finishBattery')
                    : t(lang, 'done')
              }
              disabled={savingResult || pdfBusy}
              tone={!pending.savedId && !draft?.batteryId ? 'secondary' : 'primary'}
              onPress={() => nextTest()}
            />
          </View>
        </View>
      </View>
    );
  } else if (screen.id === 'battery-summary' && draft) {
    const battery = currentBattery();
    const allSaved = battery.every((entry) => sessions.some((session) => session.id === entry.id));
    const hasCompleted = battery.some((entry) => entry.issue !== 'skipped');
    body = (
      <View style={styles.stack}>
        <Text style={styles.title}>{t(lang, 'finishBattery')}</Text>
        <Text style={styles.trial}>{measurementNotice}</Text>
        {settings.demoMode && <Text style={styles.body}>{t(lang, 'demoOn')}</Text>}
        <Text style={styles.body}>{identity(patients.find((p) => p.id === draft.patientId))}</Text>
        {!settings.demoMode &&
          hasCompleted &&
          (allSaved ? (
            <PdfActions
              lang={lang}
              busy={pdfBusy || savingResult}
              onExport={(action) => void exportPdf(action, battery)}
            />
          ) : (
            <>
              <CameraButton
                title={vi ? 'Lưu bộ đo' : 'Save test set'}
                disabled={savingResult}
                onPress={() => void saveBattery()}
              />
              <CameraButton
                title={vi ? 'Lưu và xuất PDF' : 'Save and export PDF'}
                tone="secondary"
                disabled={savingResult}
                onPress={() => void saveBattery(true)}
              />
            </>
          ))}
        {battery.map((session) => (
          <View key={session.testId} style={styles.card}>
            <Pressable
              android_disableSound
              accessibilityRole="button"
              disabled={savingResult || pdfBusy}
              onPress={() => setScreen({ id: 'battery-item', testId: session.testId })}
            >
              <Text style={styles.cardTitle}>{testInfo(lang, session.testId).title}</Text>
              <Text style={styles.body}>{batteryItemSummary(lang, session)}</Text>
              {trialReason(session, lang) && (
                <Text style={styles.caption}>{trialReason(session, lang)}</Text>
              )}
              <Text style={styles.detailLink}>{vi ? 'Xem bài' : 'Review test'}</Text>
            </Pressable>
            <CameraButton
              title={t(lang, 'repeat')}
              tone="secondary"
              disabled={savingResult || pdfBusy}
              onPress={() => retakeBatteryItem(session.testId)}
            />
          </View>
        ))}
        <CameraButton
          title={t(lang, 'done')}
          tone="secondary"
          disabled={savingResult || pdfBusy}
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
        {session && (
          <ResultDetails
            session={session}
            lang={lang}
            key={session.id}
            patientName={identity(patient)}
            diagnostics={
              role === 'admin' && pending?.attemptId === session.id
                ? pending.eyeDiagnostics
                : undefined
            }
          />
        )}
        {pending?.testId === screen.testId && recordingReview()}
        {session?.clinicianNote && sessions.some((entry) => entry.id === session.id) ? (
          <Text style={styles.body}>
            {t(lang, 'note')}: {session.clinicianNote}
          </Text>
        ) : null}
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
    const battery = savedTrialSet(sessions, session);
    body = (
      <View style={styles.stack}>
        {session && !canReviewNative(session) ? (
          <EarlierVisit
            session={session}
            lang={lang}
            identity={
              patient
                ? [showFullName && patient.name, describePatient(patient, true)]
                    .filter(Boolean)
                    .join('  |  ')
                : undefined
            }
          />
        ) : session ? (
          <>
            <ResultDetails
              session={session}
              key={session.id}
              patientName={identity(patient)}
              lang={lang}
            />
            {session.clinicianNote.length > 0 && (
              <Text style={styles.body}>
                {t(lang, 'note')}: {session.clinicianNote}
              </Text>
            )}
            <PdfActions
              lang={lang}
              busy={pdfBusy || savingResult}
              onExport={(action) => void exportPdf(action, [session])}
            />
            {battery.length > 1 && battery.every(canReviewNative) && (
              <CameraButton
                title={vi ? 'Chia sẻ PDF cả bộ' : 'Share test set PDF'}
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
  } else if (profile && uid) {
    if (screen.id === 'settings') {
      title = t(lang, 'settings');
      body = (
        <SettingsHome
          profile={profile}
          settings={settings}
          patch={patchSettings}
          guard={guard}
          open={(id, row) => go({ id }, row)}
          play={sounds.play}
          unavailable={sounds.unavailable}
          source={openSource}
          logout={signOut}
        />
      );
    } else if (screen.id === 'account') {
      title = compact ? (vi ? 'Tài khoản' : 'Account') : t(lang, 'clinicProfile');
      body = (
        <AccountSettings
          profile={profile}
          lang={lang}
          guard={guard}
          commit={commitSettings}
          saved={confirmSave}
          discard={popScreen}
          scrollTop={scrollTop}
        />
      );
    } else if (screen.id === 'preferences') {
      title = compact
        ? vi
          ? 'Tùy chọn'
          : 'Options'
        : vi
          ? 'Tùy chọn ứng dụng'
          : 'App preferences';
      body = (
        <Preferences
          settings={settings}
          patch={patchSettings}
          guard={guard}
          systemReduced={systemReduced}
        />
      );
    } else if (screen.id === 'privacy') {
      title = compact
        ? vi
          ? 'Dữ liệu'
          : 'Privacy'
        : vi
          ? 'Dữ liệu và riêng tư'
          : 'Data and privacy';
      body = <PrivacySettings settings={settings} patch={patchSettings} guard={guard} />;
    } else if (screen.id === 'roles' && role === 'admin') {
      title = compact ? (vi ? 'Vai trò' : 'Roles') : vi ? 'Phân quyền' : 'Manage roles';
      body = (
        <Roles lang={lang} vault={vault} profile={profile} guard={guard} commit={commitSettings} />
      );
    } else if (screen.id === 'audit') {
      title = compact ? (vi ? 'Nhật ký' : 'Activity') : vi ? 'Nhật ký hoạt động' : 'Activity log';
      body = <ActivityLog lang={lang} vault={vault} profile={profile} />;
    } else if (screen.id === 'feedback') {
      title = compact
        ? vi
          ? 'Phản hồi'
          : 'Feedback'
        : vi
          ? 'Góp ý và báo lỗi'
          : 'Feedback and bugs';
      body = (
        <FeedbackPage
          lang={lang}
          uid={uid}
          guard={guard}
          onClose={popScreen}
          scrollTop={scrollTop}
        />
      );
    }
    if (body) body = <Reveal>{body}</Reveal>;
  }

  if (!uid) return null;
  if (!booted) return <AccessLoading label={t(auth.language, 'loading')} />;
  if (locked) {
    return (
      <RecordsLocked
        retry={() => {
          setBooted(false);
          setBootAttempt((value) => value + 1);
        }}
      />
    );
  }

  // Camera checks stay independent of charts, account controls and biometric prompts.
  if (cameraCheck) return body;
  const isForm =
    screen.id === 'form' && !settings.demoMode && (screen.patientId === null || !!selected);
  const longHeader = !pinnedRecord && compact && title.length > 12;
  const visit =
    canMeasure &&
    !!draft &&
    (fullScreen ||
      (!!testCalibration &&
        ['instructions', 'report', 'battery-summary', 'battery-item'].includes(screen.id)));
  const content = fullScreen ? (
    <View style={styles.flex}>{body}</View>
  ) : isForm ? (
    <RecordEditor
      key={selected?.id ?? 'new'}
      lang={lang}
      patient={selected ?? null}
      records={patients}
      guard={guard}
      navigation={navigation}
      discard={popScreen}
      save={saveForm}
      busy={writingForm}
    />
  ) : (
    <PageScroll key={screen.id} navigation={navigation} contentStyle={styles.content}>
      {longHeader && childPage && (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      )}
      {banner &&
        (banner === t(lang, 'saved') ? (
          <Note kind="success" testID="saved-notice">
            {banner}
          </Note>
        ) : (
          <Note kind="error" testID="action-error">
            {banner}
          </Note>
        ))}
      {changed && (
        <RecordNotice
          lang={lang}
          patient={changed}
          owner={patientOwner(changed)}
          busy={writingForm}
          onChange={changeDeletion}
          open={() => go({ id: 'patient', patientId: changed.id }, 'patient-restored-open')}
        />
      )}
      {body}
      {screen.id === 'home' && <QuickSignInOffer lang={lang} />}
    </PageScroll>
  );
  return (
    <ReducedMotion.Provider value={systemReduced || settings.reduceMotion === true}>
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
            'settings',
            'privacy',
            'account',
            'preferences',
            'roles',
            'audit',
            'feedback',
          ].includes(screen.id) && styles.home,
          screen.id === 'patients' && styles.whitePage,
        ]}
      >
        {childPage ? (
          <BackHeader
            record={pinnedRecord}
            title={longHeader ? t(lang, 'back') : title}
            label={t(lang, 'back')}
            onBack={goBack}
            disabled={writingForm}
          />
        ) : (
          !fullScreen && (
            <HeaderBar>
              <BrandIcon size={36} />
              <Text
                style={[styles.brand, styles.flex]}
                accessibilityLabel="Vestibular Screening Aid"
              >
                {compact || width / fontScale < 320 ? 'VSA' : 'Vestibular Screening Aid'}
              </Text>
              <Pressable
                android_disableSound
                ref={
                  navigation.restore?.row === 'home-settings' ? navigation.destination : undefined
                }
                accessibilityRole="button"
                testID="home-settings"
                accessibilityLabel={t(lang, 'settings')}
                onPress={() => go({ id: 'settings' }, 'home-settings')}
                style={styles.iconButton}
              >
                <Settings size={21} color={clinicColors.primary} />
                {!compact && width / fontScale >= 360 && (
                  <Text style={styles.shortcut}>{t(lang, 'settings')}</Text>
                )}
              </Pressable>
            </HeaderBar>
          )
        )}
        {visit && draft ? (
          <VisitCamera
            key={JSON.stringify([
              uid,
              draft.patientId,
              draft.anonymous,
              draft.startedAt,
              draft.batteryId,
              sessionId,
            ])}
            lang={lang}
            diagnostics={role === 'admin'}
            showPreview={fullScreen && !(screen.id === 'calibrate' && advanceAfterCalibration)}
            expiresFrom={calibration ? Date.parse(calibration.recordedAt) : undefined}
            onEnd={endCamera}
          >
            {content}
          </VisitCamera>
        ) : (
          content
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
    </ReducedMotion.Provider>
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
      android_disableSound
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

function PdfActions({
  lang,
  busy,
  onExport,
}: {
  lang: ClinicSettings['language'];
  busy: boolean;
  onExport: (action: 'print' | 'share') => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.half}>
        <CameraButton
          title={busy ? t(lang, 'makingPdf') : t(lang, 'pdf')}
          tone="secondary"
          disabled={busy}
          onPress={() => onExport('print')}
        />
      </View>
      <View style={styles.half}>
        <CameraButton
          title={t(lang, 'share')}
          tone="secondary"
          disabled={busy}
          onPress={() => onExport('share')}
        />
      </View>
    </View>
  );
}

function ResultDetails({
  session,
  lang,
  patientName,
  diagnostics,
}: {
  session: ExamSession;
  lang: ClinicSettings['language'];
  patientName: string;
  diagnostics?: EyeDiagnostics;
}) {
  const [expanded, setExpanded] = useState(false);
  const vi = lang === 'vi';
  const flag = worstFlag(session.rows.map((row) => row.flag));
  const rows = session.rows.filter((row) => row.id !== 'npc' && hasMetricValue(row));
  const reason = trialReason(session, lang);
  const eyes = trialEyes(session, lang);
  const signal = signalLabel(lang, session);
  const invalid = session.quality === 'INVALID';
  const skipped = session.issue === 'skipped';
  return (
    <View style={styles.stack}>
      {session.trial && <Text style={styles.trial}>{trialLegend(lang, session)}</Text>}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          {[
            testInfo(lang, session.testId).title,
            eyes.length
              ? eyes.length === 2
                ? vi
                  ? 'Hai mắt'
                  : 'Both eyes'
                : vi
                  ? 'Mắt ' + eyes[0].toLowerCase()
                  : eyes[0] + ' eye'
              : null,
          ]
            .filter(Boolean)
            .join(' | ')}
        </Text>
        <Text style={styles.caption}>
          {patientName} | {dateText(session, lang, true)}
        </Text>
        <Text
          testID="result-outcome"
          accessibilityRole="header"
          style={[styles.outcome, !session.trial && { color: flagColor[qualityRank(session)] }]}
        >
          {batteryItemSummary(lang, session)}
        </Text>
        {reason && <Text style={styles.body}>{reason}</Text>}
        {invalid && !session.issue && (
          <Text style={styles.body}>
            {vi
              ? 'Kiểm tra ánh sáng, căn mắt rồi làm lại.'
              : 'Check lighting and eye alignment, then repeat the test.'}
          </Text>
        )}
        {!skipped && (
          <Pressable
            android_disableSound
            testID="result-toggle"
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            aria-expanded={expanded}
            onPress={() => setExpanded((value) => !value)}
            style={({ pressed }) => [
              styles.detailAction,
              pressed && { backgroundColor: clinicColors.soft },
            ]}
          >
            <Text style={styles.detailLink}>
              {expanded
                ? vi
                  ? 'Ẩn chi tiết'
                  : 'Hide details'
                : vi
                  ? 'Xem chi tiết'
                  : 'View details'}
            </Text>
          </Pressable>
        )}
      </View>
      {expanded && (
        <View style={styles.stack} testID="result-details">
          {session.trial && <Text style={styles.body}>{trialEvidence(session, lang)}</Text>}
          <Text style={styles.body}>
            {[
              session.deviceModel,
              session.durationMs === null ? null : (session.durationMs / 1000).toFixed(1) + ' s',
              session.trial || session.fps === null ? null : fileRateText(session.fps) + ' fps',
            ]
              .filter(Boolean)
              .join(' | ')}
          </Text>
          {signal && !session.issue && <Text style={styles.body}>{signal}</Text>}
          {rows.map((row) => (
            <View key={row.id} style={styles.card}>
              <Text style={styles.cardTitle}>{resultMetricLabel(lang, row)}</Text>
              <Text style={{ color: flagColor[row.flag], fontFamily: faces.bold, fontSize: 19 }}>
                {metricText(lang, row)}
                {row.flag === 'unscored' ? '' : ' | ' + flagLabel(lang, row.flag)}
              </Text>
            </View>
          ))}
          <TraceChart traces={session.trace} testId={session.testId} lang={lang} />
          {flag !== 'unscored' && <Text style={styles.body}>{readingFor(lang, flag)}</Text>}
          {diagnostics && <EyeSignalDetails audit={diagnostics} lang={lang} />}
        </View>
      )}
    </View>
  );
}

function batteryItemSummary(lang: ClinicSettings['language'], session: ExamSession) {
  if (session.issue) return signalLabel(lang, session);
  const ruler = session.rows.find((row) => row.id === 'npc' && hasMetricValue(row));
  if (ruler) return resultMetricLabel(lang, ruler) + ' | ' + metricText(lang, ruler);
  return resultQuality(lang, session.quality);
}

const styles = StyleSheet.create({
  half: { flex: 1, minWidth: 140 },
  outcome: {
    fontFamily: faces.bold,
    fontSize: 22,
    lineHeight: 31,
    color: clinicColors.ink,
    marginTop: 5,
  },
  detailAction: {
    minHeight: 48,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    borderRadius: 8,
  },
  detailLink: {
    color: clinicColors.primary,
    fontFamily: faces.semi,
    fontSize: 15,
    lineHeight: 22,
    textDecorationLine: 'underline',
  },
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
  brand: { fontFamily: faces.bold, fontSize: 14, lineHeight: 20, color: clinicColors.ink },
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
  pressed: { opacity: 0.7 },
  iconButton: {
    flexDirection: 'row',
    gap: 5,
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: { fontFamily: faces.regular, color: cameraColors.muted, fontSize: 13, lineHeight: 20 },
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
  trial: {
    fontFamily: faces.semi,
    backgroundColor: clinicColors.soft,
    color: clinicColors.petrol,
    fontSize: 14,
    lineHeight: 21,
    padding: 12,
    borderRadius: 12,
  },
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
  track: { height: 8, backgroundColor: cameraColors.soft, borderRadius: 4, marginBottom: 6 },
  meter: { height: 8, borderRadius: 4 },
});
