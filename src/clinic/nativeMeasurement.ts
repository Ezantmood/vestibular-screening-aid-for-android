import type { ExamSession, Lang, NativeTrialSource } from './types';
import { metricFitsMapping } from './rules';
import { hasPairedEyes } from './trace';
import { fileRateText } from '../camera/fileRate';

// The native recorder has no independent exposure witness. Neither batched
// Camera2 timestamps nor the diagnostic file average can qualify a measurement.
// There is deliberately no setting, demo role or persisted flag to bypass this.
export function nativeMeasurementAvailable(): boolean {
  return false;
}

// Legacy rows remain readable as history. No existing Android ExamSession
// contains verifiable per-frame evidence for the independent 240 Hz target.
export function eligibleNativeResult(_session: ExamSession): boolean {
  return false;
}

export function requiresNativeMeasurement(screen: string) {
  return [
    'setup',
    'instructions',
    'calibrate',
    'run',
    'extended',
    'report',
    'battery-summary',
    'battery-item',
    'compare',
  ].includes(screen);
}

/** Camera trials are separate from the independent 240 Hz acceptance path. */
export function nativeTrialSource(
  mode: { lensFacing: string; fpsMin: number; fpsMax: number },
  timestamps: readonly (number | null)[],
  clockReliable: boolean,
  coordinates: NativeTrialSource['coordinates'] = 'relative',
): NativeTrialSource {
  if (mode.lensFacing !== 'FRONT' && mode.lensFacing !== 'BACK') throw Error('Unknown lens');
  const source: NativeTrialSource = {
    lens: mode.lensFacing,
    requestedMin: mode.fpsMin,
    requestedMax: mode.fpsMax,
    analysedHz: null,
    analysedFrames: timestamps.length,
    coordinates,
  };
  const first = timestamps[0];
  const last = timestamps.at(-1);
  if (
    first == null ||
    last == null ||
    last <= first ||
    timestamps.some(
      (p, i) => p === null || !Number.isSafeInteger(p) || (i > 0 && p <= (timestamps[i - 1] ?? p)),
    )
  ) {
    return { ...source, limitation: 'timing' };
  }
  source.analysedHz = ((timestamps.length - 1) * 1_000_000) / (last - first);
  if (
    !clockReliable ||
    timestamps.some((p, i) => i > 0 && p !== null && p - (timestamps[i - 1] ?? p) > 150_000)
  )
    source.limitation = 'timing';
  return source;
}

export function nativeTrial(session: ExamSession): boolean {
  if (
    session.trial !== 'android-v1' ||
    !['RECORDED', 'INVALID'].includes(session.quality) ||
    !session.rows.every((row) => row.flag === 'unscored') ||
    (session.quality === 'INVALID' && session.rows.length > 0)
  )
    return false;
  if (session.issue === 'skipped')
    return (
      !!session.batteryId &&
      session.quality === 'INVALID' &&
      session.npcCm === null &&
      !session.trace.length
    );
  const source = session.nativeSource;
  if (
    !source ||
    !['relative', 'screen', 'pupil'].includes(source.coordinates) ||
    !Number.isSafeInteger(source.analysedFrames) ||
    source.analysedFrames < 0 ||
    (source.analysedHz !== null && source.analysedFrames < 2) ||
    !['FRONT', 'BACK'].includes(source.lens) ||
    !Number.isSafeInteger(source.requestedMin) ||
    !Number.isSafeInteger(source.requestedMax) ||
    source.requestedMin < 1 ||
    source.requestedMax < source.requestedMin ||
    [session.fps, session.durationMs, source.analysedHz].some(
      (n) => n !== null && (!Number.isFinite(n) || n <= 0),
    ) ||
    (source.limitation !== undefined &&
      !['timing', 'signal', 'alignment', 'two-eyes'].includes(source.limitation)) ||
    (source.limitation && session.rows.some((r) => r.id !== 'npc')) ||
    (!source.limitation && (!source.analysedHz || !session.fps || !session.durationMs)) ||
    !session.calibration ||
    !Number.isSafeInteger(session.calibration.frames) ||
    session.calibration.frames <= 0 ||
    !Number.isSafeInteger(session.calibration.points) ||
    session.calibration.points < 9 ||
    (source.coordinates === 'screen' &&
      (session.calibration.points !== 14 ||
        (session.rows.length > 0 && session.trace.length !== 2))) ||
    !session.rows.every((row) => metricFitsMapping(row, source.coordinates === 'screen')) ||
    new Set(session.trace.map((e) => e.eyeSide)).size !== session.trace.length ||
    !session.trace.every(
      (e) =>
        ['left', 'right'].includes(e.eyeSide) &&
        Array.isArray(e.points) &&
        e.points.every(
          (p, i) =>
            p &&
            Number.isFinite(p.tMs) &&
            p.tMs >= 0 &&
            (i === 0 || p.tMs > e.points[i - 1].tMs) &&
            (p.x === null || Number.isFinite(p.x)) &&
            (p.y === null || Number.isFinite(p.y)),
        ),
    )
  )
    return false;
  if (session.testId !== 'npc')
    return session.npcCm === null && session.rows.every((row) => row.id !== 'npc');
  if (session.batteryId) return false;
  if (session.quality === 'INVALID') return session.npcCm === null;
  return (
    hasPairedEyes(session.trace) &&
    session.npcCm !== null &&
    Number.isFinite(session.npcCm) &&
    session.npcCm >= 0 &&
    session.npcCm <= 40 &&
    session.rows.find((row) => row.id === 'npc')?.value === session.npcCm.toFixed(1)
  );
}

export function canReviewNative(session: ExamSession) {
  return session.trial === undefined ? eligibleNativeResult(session) : nativeTrial(session);
}

export function trialLegend(lang: Lang, session?: ExamSession) {
  if (session?.nativeSource?.coordinates === 'relative')
    return lang === 'vi'
      ? 'Đo thử tương đối | Không chấm điểm | Chưa xác minh 240 FPS | Không dùng để chẩn đoán'
      : 'Relative trial | Unscored | 240 FPS unverified | Not for diagnosis';
  return lang === 'vi'
    ? 'Thử nghiệm | Không chấm điểm | Chưa xác minh 240 FPS | Không dùng để chẩn đoán'
    : 'Experimental | Unscored | 240 FPS unverified | Not for diagnosis';
}

export function trialReason(session: ExamSession, lang: Lang) {
  const vi = lang === 'vi';
  const limitation = session.nativeSource?.limitation;
  return (
    limitation &&
    {
      timing: vi
        ? 'Thời gian hoặc nhịp khung hình chưa tin cậy. Đã ẩn chỉ số tự động.'
        : 'Timing uncertain. Automatic metrics withheld.',
      signal: vi ? 'Thiếu tín hiệu mắt ổn định.' : 'Insufficient stable eye signal.',
      'two-eyes': vi
        ? 'NPC cần tín hiệu đồng thời từ cả hai mắt.'
        : 'NPC requires both eyes simultaneously.',
      alignment: vi
        ? 'Chưa đủ dữ liệu để tính chỉ số. Thử hiệu chỉnh đầy đủ.'
        : 'Insufficient data for metrics. Try full calibration.',
    }[limitation]
  );
}

export function trialEyes(session: ExamSession, lang: Lang) {
  const vi = lang === 'vi';
  return session.trace
    .filter((e) => e.points.some((p) => p.x !== null && p.y !== null))
    .map((e) => (e.eyeSide === 'left' ? (vi ? 'Trái' : 'Left') : vi ? 'Phải' : 'Right'));
}

export function trialEvidence(session: ExamSession, lang: Lang) {
  const vi = lang === 'vi';
  const source = session.nativeSource;
  if (!source) return '';
  const lens =
    source.lens === 'FRONT'
      ? vi
        ? 'Camera trước'
        : 'Front camera'
      : vi
        ? 'Camera sau'
        : 'Rear camera';
  const range =
    source.requestedMin === source.requestedMax
      ? String(source.requestedMax)
      : source.requestedMin + '–' + source.requestedMax;
  const eyes = trialEyes(session, lang);
  const unit = {
    relative: vi ? 'tương đối theo bề rộng mắt' : 'relative to eye width',
    screen: vi ? 'theo màn hình' : 'screen coordinates',
    pupil: vi ? 'tọa độ đồng tử' : 'pupil coordinates',
  }[source.coordinates];
  return [
    lens,
    (vi ? 'Yêu cầu ' : 'Requested ') + range + ' FPS',
    (vi ? 'Tệp ' : 'File ') + fileRateText(session.fps) + ' FPS',
    (vi ? 'Phân tích ' : 'Analysed ') +
      fileRateText(source.analysedHz) +
      (vi ? ' hình/s' : ' frames/s'),
    source.analysedFrames + (vi ? ' mẫu' : ' samples'),
    eyes.length ? eyes.join(' / ') + ' (' + unit + ')' : null,
  ]
    .filter(Boolean)
    .join(' | ');
}
