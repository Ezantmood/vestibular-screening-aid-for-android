import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  SlidersHorizontal,
  RotateCcw,
  Video,
  X,
  Info,
  CheckCircle2,
} from 'lucide-react';
import type { Lang, ClinicTestId, Patient } from '../../src/clinic/types';
import { testInfo } from '../../src/clinic/copy';
import { marker, type EyeMode } from '../../src/camera/landmarkFrame';
import type { DisplaySample } from '../../src/clinic/assessment';
import type { CalibrationMapper } from '../../src/eyetracking/calibration/calibration';
import { sameCalibrationContext } from '../../src/eyetracking/calibration/calibration';
import { tr } from '../../web/ui';
import { Stage } from '../../web/Stage';
import { PatientIdentifiers } from '../Patients';
import { useClinic } from '../context';
import type { Result } from '../records';
import { LiveStream, type LiveFailure, type Status, type Selection } from './liveStream';
import { TemporaryVideo, canReplay, type ReplayData, replayData } from './Replay';
import { analyseRecording, analyseTrial } from './analyse';
import { contextFor, mapperFor, type Check } from './calibration';
import { signalHint, signalMessages, checkCopy } from './copy';
import { Fixations } from './Fixations';
import { Timing } from './Timing';

type Page = 'align' | 'fixations' | 'confirm' | 'test' | 'processing';
type Props = {
  test: ClinicTestId;
  attemptId: string;
  patient: Patient | null;
  batteryId?: string;
  facing: 'user' | 'environment';
  back: (reason?: LiveFailure) => void;
  done: (result: Result, replay: ReplayData | null, wantedVideo: boolean) => void;
};
function tracking(lang: Lang, status: Status | null) {
  if (!status) return tr(lang)('Loading eye tracker…', 'Đang tải bộ theo dõi mắt…');
  if (status.hint === 'READY' && !status.stable) return tr(lang)('Hold still', 'Giữ yên');
  return signalHint(lang, status.hint);
}
function Rate({
  lang,
  status,
  wrongLens,
}: {
  lang: Lang;
  status: Status | null;
  wrongLens: boolean;
}) {
  const tx = tr(lang);
  const ready = status?.readiness === 'verified' && !wrongLens;
  const label = status?.readiness;
  const checking = !status || label === 'checking';
  const text = wrongLens
    ? tx(
        'Wrong camera. Close it and select the correct source.',
        'Sai camera. Hãy đóng camera và chọn lại nguồn hình.',
      )
    : checking
      ? tx('Checking camera speed…', 'Đang kiểm tra tốc độ camera…')
      : ready
        ? tx(
            'Frame checks passed. For testing only.',
            'Đạt kiểm tra khung hình. Chỉ dùng để thử nghiệm.',
          )
        : label === 'below-target'
          ? tx(
              'Camera speed is below target. Unscored trial only.',
              'Camera chưa đủ nhanh. Chỉ đo thử, không chấm điểm.',
            )
          : label === 'analysis'
            ? tx(
                'Limited tracking. Unscored trial only.',
                'Theo dõi mắt còn hạn chế. Chỉ đo thử, không chấm điểm.',
              )
            : tx(
                'Camera speed is not verified. Unscored trial only.',
                'Chưa xác minh tốc độ camera. Chỉ đo thử, không chấm điểm.',
              );
  return (
    <div className={'capture-verdict' + (ready ? ' clear' : '')} id="camera-verdict">
      {ready ? <CheckCircle2 aria-hidden="true" /> : <Info aria-hidden="true" />}
      <p data-testid="rate-label" role="status">
        {text}
      </p>
    </div>
  );
}
export function CameraVisit({ test, attemptId, patient, batteryId, back, done, facing }: Props) {
  const patientId = patient?.id ?? null;
  const { lang, who, view } = useClinic(),
    tx = tr(lang);
  const video = useRef<HTMLVideoElement>(null);
  const live = useRef<LiveStream | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const clip = useRef<TemporaryVideo | null>(null);
  const take = useRef<{
    trial: boolean;
    start: number;
    mapper: CalibrationMapper | null;
    display: DisplaySample[];
  } | null>(null);
  const [page, setPage] = useState<Page>('align');
  const [status, setStatus] = useState<(Status & { source: LiveStream }) | null>(null);
  const [panel, setPanel] = useState<'alignment' | 'timing' | null>(null);
  const previousPanel = useRef<typeof panel>(null);
  const closePanel = () => {
    const source = live.current;
    if (source) {
      source.stopDiagnostics();
      setStatus({ ...source.status(), source });
    }
    setPanel(null);
  };
  useEffect(() => {
    const previous = previousPanel.current;
    previousPanel.current = panel;
    if (!panel) {
      if (previous) {
        const name = previous === 'alignment' ? 'alignment-options' : 'preview-timing';
        document.querySelector<HTMLElement>('[data-testid=' + name + ']')?.focus();
      }
      return;
    }
    document.querySelector<HTMLElement>('.camera-tools-back')?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [panel]);
  const [selection, setSelection] = useState<Selection>({ mode: 'both', inputMirrored: false });
  const [confirmed, confirm] = useState(false);
  const [oneOnly, acceptOne] = useState(false);
  const [full, setFull] = useState(false);
  const [replay, setReplay] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [relative, setRelative] = useState(false);
  const [retryStart, setRetryStart] = useState(false);
  const active = useRef(false);
  const [trialAtTap, setTrialAtTap] = useState(false);
  const preview = page === 'align' || page === 'confirm';
  const onBack = useRef(back);
  useEffect(() => {
    onBack.current = back;
  }, [back]);
  const leave = (reason?: LiveFailure) => {
    if (!active.current) return;
    active.current = false;
    clip.current?.discard();
    live.current?.close();
    onBack.current(reason);
  };
  useEffect(() => {
    active.current = true;
    const source = new LiveStream((reason) => leave(reason), test === 'smooth-pursuit');
    live.current = source;
    void source.open(video.current!, facing);
    const hidden = () => {
      if (document.hidden) leave('interrupted');
    };
    const hide = () => leave('interrupted');
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', hide);
      active.current = false;
      clip.current?.discard();
      source.close();
    };
  }, [facing, test]);
  useEffect(() => {
    // While the stimulus is on screen only the tracking cue is visible.
    // Keep sampling the camera independently of React and its preview UI.
    const refresh = () => {
      const source = live.current;
      if (!active.current || !source?.stream) return;
      if (preview) setStatus({ ...source.status(), source });
      else {
        const cue = source.tracking();
        setStatus((current) =>
          current && (current.hint !== cue.hint || current.stable !== cue.stable)
            ? { ...current, ...cue }
            : current,
        );
      }
    };
    refresh();
    const tick = setInterval(refresh, 120);
    return () => clearInterval(tick);
  }, [preview, facing]);
  useEffect(() => {
    if (page !== 'fixations' && page !== 'test') return;
    // Ask only while the participant follows a stimulus. Denial, revocation
    // and missing support leave all interruption checks in force.
    const request = async () => {
      try {
        return await navigator.wakeLock?.request('screen');
      } catch {
        return undefined;
      }
    };
    const pending = request();
    return () => {
      // The permission decision may arrive after cancellation or unmount.
      void pending.then((lock) => lock?.release()).catch(() => {});
    };
  }, [page]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('.camera-visit main')?.focus({ preventScroll: true });
  }, [page]);
  const source = status?.source;
  const change = (next: Selection) => {
    if (!source) return;
    source.select(next);
    confirm(false);
    acceptOne(false);
    setStatus({ ...source.status(), source });
    setCheck(null);
    setSelection(next);
    setRetryStart(false);
    if (next.mode !== 'both') setFull(false);
  };
  const size = source?.size;
  const mirror = !selection.inputMirrored;
  const activeFacing = source?.stream?.getVideoTracks()[0]?.getSettings().facingMode;
  const { mode } = selection;
  const comparing = !!status?.diagnostic && status.diagnostic.phase !== 'complete';
  const wrongLens = !!activeFacing && activeFacing !== facing;
  const verifiable = status?.readiness === 'verified' && !wrongLens;
  const canStart =
    !wrongLens &&
    !comparing &&
    status?.stable &&
    status.measured.elapsedMs >= 3100 &&
    confirmed &&
    (mode === 'both' || oneOnly);
  const hint = tracking(lang, status);
  const needsContinuity = test === 'smooth-pursuit' && (!check?.valid || relative);
  const readyToRecord = (cue: Pick<Status, 'analysisReady' | 'pursuitReady'>) =>
    cue.analysisReady && (!needsContinuity || cue.pursuitReady);
  const waitingForPace =
    page === 'confirm' &&
    !check?.failedPoints &&
    status?.readiness === 'verified' &&
    !readyToRecord(status);
  const allowedToRecord =
    canStart &&
    (!verifiable || readyToRecord(status)) &&
    !!check &&
    !check.failedPoints &&
    (!full || check.valid || relative);
  function begin(next: 'test' | 'fixations') {
    // The preview repaints at 120 ms intervals. Recheck the latest capture at the tap.
    const current = source?.status();
    if (
      !source ||
      !canStart ||
      !current?.stable ||
      (current.diagnostic && current.diagnostic.phase !== 'complete') ||
      (next === 'test' &&
        (!allowedToRecord ||
          (verifiable && (current.readiness !== 'verified' || !readyToRecord(current)))))
    ) {
      setRetryStart(true);
      if (source && current) setStatus({ ...current, source });
      return;
    }
    setRetryStart(false);
    if (next === 'fixations') setRelative(false);
    if (next === 'test') setTrialAtTap(!verifiable);
    if (next === 'test' && replay && source.stream) {
      // Prepare the optional silent replay outside the presentation loop.
      // No capture occurs during preparation or the countdown.
      try {
        clip.current = new TemporaryVideo(source.stream);
      } catch {
        clip.current = null;
      }
    }
    setPage(next);
  }
  function geometry() {
    const area = board.current?.querySelector<HTMLElement>('.stage-board');
    if (!area || !source) throw Error('No board');
    return contextFor(source, area, check?.context);
  }
  function start(clock: number, width: number) {
    try {
      const cue = source?.status();
      if (!source?.stream || !check || !cue?.stable) {
        leave('countdown');
        return false;
      }
      const context = geometry();
      if (context.viewportWidth !== width) throw Error('Width changed');
      const mapper = mapperFor(check, context, check.valid && !relative);
      const activeLens = source.stream.getVideoTracks()[0]?.getSettings().facingMode;
      if (
        (activeLens && activeLens !== facing) ||
        (!trialAtTap && (cue.readiness !== 'verified' || !readyToRecord(cue)))
      ) {
        // The detector slowed during the countdown. Do not begin a take,
        // draw a target or record a clip. A new explicit tap is required.
        clip.current?.discard();
        clip.current = null;
        setStatus({ ...source.status(), source });
        setRetryStart(true);
        setPage('confirm');
        return false;
      }
      source.begin(clock, trialAtTap ? 'trial' : 'test');
      if (clip.current) {
        try {
          clip.current.start();
        } catch {
          clip.current.discard();
          clip.current = null;
        }
      }
      take.current = { trial: trialAtTap, start: clock, mapper, display: [] };
      return true;
    } catch {
      leave('geometry');
      return false;
    }
  }
  async function finish() {
    const stoppedAt = performance.now();
    if (!active.current || !source || !check || !size || !take.current) {
      leave('interrupted');
      return;
    }
    try {
      if (!sameCalibrationContext(geometry(), check.context)) {
        leave('geometry');
        return;
      }
      const videoDone = clip.current?.finish();
      const actual = source.stream?.getVideoTracks()[0].getSettings().facingMode;
      const pending = source.finishTake(stoppedAt);
      setPage('processing');
      const tape = await pending;
      if (!active.current || document.hidden || source.signal.aborted) {
        leave('interrupted');
        return;
      }
      source.close();
      const time = performance.now();
      const analyse = take.current.trial ? analyseTrial : analyseRecording;
      const result = analyse({
        ...take.current,
        stoppedAt,
        tape,
        check,
        selection,
        testId: test,
        patientId,
        batteryId,
        ownerUid: who.uid,
        group: view.settings.normGroup,
        facing: actual === 'user' || actual === 'environment' ? actual : 'unknown',
      });
      if (!result) {
        leave(take.current.trial ? 'trial-incomplete' : 'rate');
        return;
      }
      const file = await videoDone;
      if (!active.current) return;
      if (document.hidden) {
        leave('interrupted');
        return;
      }
      const playback = file ? replayData(file, tape, size.width, size.height, mirror) : null;
      result.processingMs = performance.now() - time;
      clip.current = null;
      active.current = false;
      done({ ...result, id: attemptId }, playback, replay);
    } catch {
      leave('interrupted');
    }
  }
  const lens =
    activeFacing === 'user'
      ? tx('Front camera', 'Camera trước')
      : activeFacing === 'environment'
        ? tx('Rear camera', 'Camera sau')
        : tx('Camera direction unknown', 'Chưa rõ hướng camera');
  const side =
    mode === 'left'
      ? tx('Left eye', 'Mắt trái')
      : mode === 'right'
        ? tx('Right eye', 'Mắt phải')
        : tx('Both eyes', 'Hai mắt');
  // Use the same space during alignment and recording to preserve screen mapping.
  const stageHeader = (page === 'fixations' || page === 'test') && (
    <>
      <header>
        <strong>{testInfo(lang, test).title}</strong>
        <div className="cue-slot">
          {/* Reserve the largest translated cue before sizing the target board. */}
          {Object.values(signalMessages(lang)).map((message) => (
            <div className="cue-size" aria-hidden="true" key={message}>
              {message}
            </div>
          ))}
          <div
            data-testid="live-status"
            className={'live-status ' + (status?.stable ? 'steady' : '')}
            aria-live="off"
          >
            {hint}
          </div>
        </div>
      </header>
      <div className="stage-context" data-testid="stage-context">
        {patient && (
          <strong>
            {[patient.externalId || patient.birthDate, patient.name].filter(Boolean).join(' | ')}
          </strong>
        )}
        <span>{lens}</span>
        {trialAtTap && page === 'test' && <span>{tx('Trial', 'Thử nghiệm')}</span>}
        <span>{side}</span>
      </div>
    </>
  );
  const toggleProbe = () => {
    if (!source || page !== 'align') return;
    if (comparing) source.stopDiagnostics();
    else if (!source.startDiagnostics()) return;
    confirm(false);
    acceptOne(false);
    setReplay(false);
    setRetryStart(false);
    setStatus({ ...source.status(), source });
  };
  return (
    <div className={'camera-visit' + (preview ? ' focusing' : '')} ref={board}>
      {preview && (
        <header className="capture-head">
          {patient ? (
            <div data-testid="capture-patient">
              <strong>{patient.name}</strong>
              <PatientIdentifiers patient={patient} compact />
            </div>
          ) : (
            <div>
              <strong>{testInfo(lang, test).title}</strong>
            </div>
          )}
          <button
            className="plain"
            type="button"
            data-testid="close-camera"
            onClick={() => leave()}
          >
            <X aria-hidden="true" />
            {tx('Close camera', 'Đóng camera')}
          </button>
        </header>
      )}
      <div className={preview ? 'align-layout' : 'recording-layout'}>
        <div className={preview ? 'sensor-panel' : 'sensor-frame-only'} aria-hidden={!preview}>
          {preview && (
            <div className="capture-source" data-testid="camera-source">
              <span>
                <Camera aria-hidden="true" size={18} />
                {lens}
              </span>
              <span>{side}</span>
            </div>
          )}
          <div className={'camera-frame' + (!size ? ' loading-video' : '')}>
            <video
              ref={video}
              muted
              playsInline
              disablePictureInPicture
              className={mirror ? 'mirror' : ''}
              aria-label={tx('Live camera with eye positions', 'Camera và vị trí mắt')}
            />
            {preview &&
              size &&
              status?.eyes.map((eye) => {
                const pos = marker(eye, size.width, size.height, mirror);
                if (!pos) return null;
                return (
                  <span
                    key={eye.eyeSide}
                    className={'eye-mark ' + eye.eyeSide}
                    style={{ left: pos.x * 100 + '%', top: pos.y * 100 + '%' }}
                  >
                    <b>{eye.eyeSide === 'left' ? tx('Left', 'Trái') : tx('Right', 'Phải')}</b>
                  </span>
                );
              })}
          </div>
          {preview && (
            <div className="capture-readout">
              <div
                role="status"
                className={'signal-state ' + (status?.stable ? 'steady' : '')}
                data-testid="hint"
              >
                {status?.diagnostic?.phase === 'input' ? tx('Input only', 'Chỉ nhận hình') : hint}
              </div>
            </div>
          )}
        </div>
        {preview && (
          <main tabIndex={-1} className="capture-options">
            {panel ? (
              <>
                <button
                  type="button"
                  className="plain camera-tools-back"
                  data-testid="back-to-alignment"
                  onClick={closePanel}
                >
                  <ArrowLeft aria-hidden="true" />
                  {tx('Back to alignment', 'Về căn mắt')}
                </button>
                <div className="capture-purpose">
                  <h1>
                    {panel === 'timing'
                      ? tx('Camera details', 'Thông tin camera')
                      : tx('Alignment options', 'Tùy chọn căn mắt')}
                  </h1>
                </div>
                {panel === 'timing' ? (
                  status &&
                  size && (
                    <Timing
                      lang={lang}
                      status={status}
                      size={size}
                      facing={activeFacing}
                      toggle={toggleProbe}
                    />
                  )
                ) : (
                  <>
                    <label className="check">
                      <input
                        type="checkbox"
                        data-testid="mirrored-source"
                        disabled={!source}
                        checked={selection.inputMirrored}
                        onChange={(e) =>
                          change({ ...selection, inputMirrored: e.currentTarget.checked })
                        }
                      />
                      {tx(
                        'The source is mirrored. Swap the labels.',
                        'Nguồn đã đảo gương. Đổi nhãn hai bên.',
                      )}
                    </label>
                    {mode === 'both' && (
                      <label className="check">
                        <input
                          type="checkbox"
                          data-testid="full-check"
                          checked={full}
                          onChange={(e) => setFull(e.currentTarget.checked)}
                        />
                        {tx(
                          'Add five independent screen mapping checks.',
                          'Thêm 5 điểm kiểm tra ánh xạ màn hình.',
                        )}
                      </label>
                    )}
                    <button type="button" data-testid="confirm-alignment" onClick={closePanel}>
                      {tx('Done', 'Xong')}
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="capture-purpose">
                  {patient && <small>{testInfo(lang, test).title}</small>}
                  <h1>
                    {page === 'align'
                      ? tx('Align your eyes', 'Căn mắt')
                      : tx('Alignment check', 'Kiểm tra căn mắt')}
                  </h1>
                </div>
                <Rate lang={lang} status={status} wrongLens={wrongLens} />
                {retryStart && (
                  <p role="alert" data-testid="retry-start">
                    {tx(
                      'Not started. Check the camera and try again.',
                      'Chưa bắt đầu. Hãy kiểm tra lại camera.',
                    )}
                  </p>
                )}
                {waitingForPace && (
                  <p id="analysis-busy" data-testid="analysis-busy" role="status">
                    {status?.analysisReady
                      ? tx(
                          'Hold still until the camera can follow one eye continuously.',
                          'Giữ yên để camera theo dõi một mắt liên tục.',
                        )
                      : tx(
                          'Waiting for stable eye tracking. Close other apps if needed.',
                          'Đang chờ tín hiệu mắt ổn định. Đóng bớt ứng dụng nếu cần.',
                        )}
                  </p>
                )}
                {page === 'align' ? (
                  <>
                    {test === 'npc' ? (
                      <p className="notice">
                        {tx(
                          'NPC requires both eyes and a separate ruler.',
                          'NPC cần cả hai mắt và thước đo riêng.',
                        )}
                      </p>
                    ) : (
                      <label className="capture-side">
                        {tx('Tester’s side', 'Theo phía người thử')}
                        <select
                          data-testid="eye-mode"
                          disabled={!source}
                          value={mode}
                          onChange={(e) =>
                            change({ ...selection, mode: e.currentTarget.value as EyeMode })
                          }
                        >
                          <option value="both">{tx('Both eyes', 'Cả hai mắt')}</option>
                          <option value="left">{tx('Left only', 'Chỉ mắt trái')}</option>
                          <option value="right">{tx('Right only', 'Chỉ mắt phải')}</option>
                        </select>
                      </label>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        data-testid="eye-confirm"
                        checked={confirmed}
                        disabled={!status?.stable}
                        onChange={(e) => confirm(e.currentTarget.checked)}
                      />
                      {mode === 'both'
                        ? tx(
                            'I covered each eye in turn and checked the labels from my side.',
                            'Tôi đã che lần lượt từng mắt và kiểm tra nhãn theo phía của mình.',
                          )
                        : tx(
                            'I covered the selected eye to confirm its label.',
                            'Tôi đã che mắt được chọn để kiểm tra đúng bên.',
                          )}
                    </label>
                    {mode !== 'both' && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={oneOnly}
                          data-testid="one-only"
                          onChange={(e) => acceptOne(e.currentTarget.checked)}
                        />
                        {mode === 'left'
                          ? tx(
                              'Use only my left eye, even if both return.',
                              'Chỉ dùng mắt trái, kể cả khi thấy lại cả hai.',
                            )
                          : tx(
                              'Use only my right eye, even if both return.',
                              'Chỉ dùng mắt phải, kể cả khi thấy lại cả hai.',
                            )}
                      </label>
                    )}
                    <button
                      data-testid="calibrate"
                      disabled={!canStart}
                      onClick={() => begin('fixations')}
                    >
                      {full
                        ? tx('Align at 14 points', 'Căn mắt 14 điểm')
                        : tx('Align at 9 points', 'Căn mắt 9 điểm')}{' '}
                      <ArrowRight />
                    </button>
                    <div className="camera-links">
                      <button
                        type="button"
                        className="plain"
                        data-testid="alignment-options"
                        disabled={!source}
                        onClick={() => setPanel('alignment')}
                      >
                        <SlidersHorizontal aria-hidden="true" />
                        {tx('Alignment options', 'Tùy chọn căn mắt')}
                      </button>
                      <button
                        type="button"
                        className="plain"
                        data-testid="preview-timing"
                        disabled={!status || !size}
                        onClick={() => setPanel('timing')}
                      >
                        <Info aria-hidden="true" />
                        {tx('Camera details', 'Thông tin camera')}
                      </button>
                    </div>
                  </>
                ) : (
                  check && (
                    <>
                      <p data-testid="check-summary" role="status">
                        {checkCopy(lang, check)}
                      </p>
                      {!check.failedPoints && (
                        <>
                          <p>{testInfo(lang, test).look}</p>
                          {check.result && !check.valid && (
                            <label className="check">
                              <input
                                type="checkbox"
                                data-testid="allow-relative"
                                checked={relative}
                                onChange={(e) => setRelative(e.currentTarget.checked)}
                              />
                              {tx(
                                'Use relative movement only. No screen scores.',
                                'Chỉ dùng chuyển động tương đối. Không chấm theo màn hình.',
                              )}
                            </label>
                          )}
                          {canReplay() && (
                            <label className="check">
                              <input
                                type="checkbox"
                                data-testid="want-video"
                                checked={replay}
                                onChange={(e) => setReplay(e.currentTarget.checked)}
                              />
                              {tx(
                                'Keep a temporary silent replay on this screen only.',
                                'Chỉ giữ tạm video không âm thanh để xem lại ở màn hình này.',
                              )}
                            </label>
                          )}
                        </>
                      )}
                      {!check.failedPoints && (
                        <button
                          data-testid="begin-live"
                          aria-describedby={waitingForPace ? 'analysis-busy' : 'camera-verdict'}
                          disabled={!allowedToRecord}
                          onClick={() => begin('test')}
                        >
                          <Video />
                          {verifiable
                            ? tx('Start measurement', 'Bắt đầu đo')
                            : tx('Start trial', 'Bắt đầu đo thử')}
                        </button>
                      )}
                      <button
                        className={allowedToRecord ? 'secondary' : ''}
                        data-testid="redo-check"
                        onClick={() => {
                          setRetryStart(false);
                          setCheck(null);
                          setReplay(false);
                          confirm(false);
                          acceptOne(false);
                          setPage('align');
                        }}
                      >
                        <RotateCcw />
                        {tx('Repeat alignment', 'Căn lại mắt')}
                      </button>
                    </>
                  )
                )}
                <small>
                  {tx('Close the camera if uncomfortable.', 'Đóng camera nếu thấy khó chịu.')}
                </small>
              </>
            )}
          </main>
        )}
        {page === 'fixations' && source && (
          <Fixations
            stageHeader={stageHeader}
            stream={source}
            mode={mode}
            full={full}
            lang={lang}
            abort={leave}
            cancel={() => leave('interrupted')}
            finish={(outcome) => {
              setCheck(outcome);
              setPage('confirm');
            }}
          />
        )}
        {page === 'test' && (
          <Stage
            test={test}
            lang={lang}
            cancel={() => leave('interrupted')}
            finish={() => void finish()}
            live={{
              stageHeader,
              start,
              frame: (sample) => {
                take.current?.display.push(sample);
              },
              abort: () => leave('interrupted'),
            }}
          />
        )}
        {page === 'processing' && (
          <main tabIndex={-1} className="wrap workspace">
            <p role="status">{tx('Processing on this device…', 'Đang xử lý trên thiết bị…')}</p>
          </main>
        )}
      </div>
    </div>
  );
}
