import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, RotateCcw, Video, X } from 'lucide-react';
import type { Lang, ClinicTestId } from '../../src/clinic/types';
import { testInfo } from '../../src/clinic/copy';
import { marker, type EyeMode } from '../../src/camera/landmarkFrame';
import type { DisplaySample } from '../../src/clinic/assessment';
import type { CalibrationMapper } from '../../src/eyetracking/calibration/calibration';
import { sameCalibrationContext } from '../../src/eyetracking/calibration/calibration';
import { tr } from '../../web/ui';
import { Stage } from '../../web/Stage';
import { useClinic } from '../context';
import { fpsText } from '../strings';
import type { Result } from '../records';
import {
  LiveStream,
  MIN_ANALYSED_PER_SECOND,
  PACE_REQUIRED,
  PACE_WINDOW_SECONDS,
  type LiveFailure,
  type Status,
  type Selection,
} from './liveStream';
import { TemporaryVideo, canReplay, type ReplayData, replayData } from './Replay';
import { analyseRecording } from './analyse';
import { contextFor, mapperFor, type Check } from './calibration';
import { signalHint, checkCopy } from './copy';
import { Fixations } from './Fixations';
import { Timing } from './Timing';

type Page = 'align' | 'fixations' | 'confirm' | 'test' | 'processing';
type Props = {
  test: ClinicTestId;
  patientId: string | null;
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
function Rate({ lang, status }: { lang: Lang; status: Status | null }) {
  const tx = tr(lang);
  const ev = status?.measured;
  return (
    <div className="fps-box">
      <div className="line">
        <strong data-testid="live-fps">{fpsText(ev?.received ?? null)} FPS</strong>
        <small>{tx('Target 120 FPS', 'Mục tiêu 120 FPS')}</small>
      </div>
      <small data-testid="rate-label">
        {!ev || ev.elapsedMs < 3100
          ? tx('Checking frame rate…', 'Đang kiểm tra tốc độ khung…')
          : ev.result === 'below-target'
            ? tx(
                'Below target. Use for technical review only.',
                'Dưới mục tiêu. Chỉ dùng để thử kỹ thuật.',
              )
            : tx('Speed not verified on this device.', 'Chưa xác nhận tốc độ trên thiết bị này.')}
      </small>
      {ev?.path === 'video-presentation' && (
        <small>
          {tx(
            'Display frames only. Sensor speed is unknown.',
            'Chỉ đếm khung hiển thị. Chưa biết tốc độ cảm biến.',
          )}
        </small>
      )}
    </div>
  );
}

export function CameraVisit({ test, patientId, batteryId, back, done, facing }: Props) {
  const { lang, who, view } = useClinic(),
    tx = tr(lang);
  const video = useRef<HTMLVideoElement>(null);
  const live = useRef<LiveStream | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const clip = useRef<TemporaryVideo | null>(null);
  const take = useRef<{
    start: number;
    mapper: CalibrationMapper | null;
    display: DisplaySample[];
  } | null>(null);
  const [page, setPage] = useState<Page>('align');
  const [status, setStatus] = useState<(Status & { source: LiveStream }) | null>(null);
  const [selection, setSelection] = useState<Selection>({ mode: 'both', inputMirrored: false });
  const [confirmed, confirm] = useState(false);
  const [oneOnly, acceptOne] = useState(false);
  const [full, setFull] = useState(false);
  const [replay, setReplay] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [relative, setRelative] = useState(false);
  const [retryStart, setRetryStart] = useState(false);
  const active = useRef(false);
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
    source?.select(next);
    confirm(false);
    acceptOne(false);
    setStatus(null);
    setCheck(null);
    setSelection(next);
    setRetryStart(false);
    if (next.mode !== 'both') setFull(false);
  };
  const size = source?.size;
  const mirror = !selection.inputMirrored;
  const activeFacing = preview
    ? source?.stream?.getVideoTracks()[0]?.getSettings().facingMode
    : undefined;
  const { mode } = selection;
  const canStart =
    status?.stable &&
    status.measured.elapsedMs >= 3100 &&
    confirmed &&
    (mode === 'both' || oneOnly);
  const hint = tracking(lang, status);
  const needsContinuity = test === 'smooth-pursuit' && (!check?.valid || relative);
  const readyToRecord = (cue: Pick<Status, 'analysisReady' | 'pursuitReady'>) =>
    cue.analysisReady && (!needsContinuity || cue.pursuitReady);
  const waitingForPace =
    page === 'confirm' && !check?.failedPoints && (!status || !readyToRecord(status));
  function begin(next: 'test' | 'fixations') {
    // The preview repaints at 120 ms intervals. Recheck the latest capture at the tap.
    const current = source?.status();
    if (!source || !current?.stable || (next === 'test' && !readyToRecord(current))) {
      setRetryStart(true);
      if (source && current) setStatus({ ...current, source });
      return;
    }
    setRetryStart(false);
    if (next === 'fixations') setRelative(false);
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
      const cue = source?.tracking();
      if (!source?.stream || !check || !cue?.stable) {
        leave('countdown');
        return false;
      }
      const context = geometry();
      if (context.viewportWidth !== width) throw Error('Width changed');
      const mapper = mapperFor(check, context, check.valid && !relative);
      if (!readyToRecord(cue)) {
        // The detector slowed during the countdown. Do not begin a take,
        // draw a target or record a clip. A new explicit tap is required.
        clip.current?.discard();
        clip.current = null;
        setStatus({ ...source.status(), source });
        setRetryStart(true);
        setPage('confirm');
        return false;
      }
      source.begin(clock, 'test');
      if (clip.current) {
        try {
          clip.current.start();
        } catch {
          clip.current.discard();
          clip.current = null;
        }
      }
      take.current = { start: clock, mapper, display: [] };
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
      const tape = source.end();
      const videoDone = clip.current?.finish();
      const actual = source.stream?.getVideoTracks()[0].getSettings().facingMode;
      source.close();
      setPage('processing');
      const time = performance.now();
      const result = analyseRecording({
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
      if (result.quality === 'INVALID') clip.current?.discard();
      const file = await videoDone;
      if (!active.current) return;
      if (document.hidden) {
        leave('interrupted');
        return;
      }
      const playback =
        file && result.quality !== 'INVALID'
          ? replayData(file, tape, size.width, size.height, mirror)
          : null;
      result.processingMs = performance.now() - time;
      clip.current = null;
      active.current = false;
      done(result, playback, replay);
    } catch {
      leave('interrupted');
    }
  }
  return (
    <div className="camera-visit" ref={board}>
      <div className={preview ? 'align-layout wrap workspace' : 'recording-layout'}>
        <div className={preview ? 'sensor-panel' : 'sensor-frame-only'} aria-hidden={!preview}>
          {preview && (
            <div className="line">
              <strong>
                <Camera size={19} /> {tx('Camera preview', 'Xem camera')}
              </strong>
              <button className="plain" data-testid="close-camera" onClick={() => leave()}>
                <X />
                {tx('Close', 'Đóng')}
              </button>
            </div>
          )}
          <div className="camera-frame">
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
                    <b>{eye.eyeSide === 'left' ? tx('L', 'T') : tx('R', 'P')}</b>
                  </span>
                );
              })}
          </div>
          {preview && (
            <>
              <div
                role="status"
                className={'signal-state ' + (status?.stable ? 'steady' : '')}
                data-testid="hint"
              >
                {hint}
              </div>
              {size && (
                <small className="camera-size">
                  {activeFacing === 'user'
                    ? tx('Front camera', 'Camera trước')
                    : activeFacing === 'environment'
                      ? tx('Rear camera', 'Camera sau')
                      : tx('Video input', 'Đầu vào video')}{' '}
                  · {size.width} × {size.height}
                </small>
              )}
              {activeFacing && facing !== activeFacing && (
                <p className="signal-state" role="alert">
                  {tx(
                    'The requested camera is unavailable. Check the preview before continuing.',
                    'Không mở được camera đã chọn. Kiểm tra hình ảnh trước khi tiếp tục.',
                  )}
                </p>
              )}
              <Rate lang={lang} status={status} />
              {page === 'align' && status && size && (
                <Timing lang={lang} size={size} status={status} facing={activeFacing} />
              )}
            </>
          )}
        </div>
        {preview && (
          <main tabIndex={-1} className="sheet stack">
            {waitingForPace ? (
              <div className="notice" id="analysis-busy" data-testid="analysis-busy">
                {status?.analysisReady ? (
                  <p role="status" data-testid="pursuit-busy">
                    {tx(
                      'Waiting for 1.8 seconds of continuous tracking in one eye. Check the lighting and close other apps. Start when the button is available.',
                      'Đang chờ theo dõi liên tục 1,8 giây ở cùng một mắt. Hãy kiểm tra ánh sáng, đóng bớt ứng dụng và nhấn ghi khi nút khả dụng.',
                    )}
                  </p>
                ) : (
                  <>
                    <strong aria-live="off" data-testid="analysis-progress">
                      {status?.paceProgress ?? '—'}/{PACE_REQUIRED}{' '}
                      {tx(
                        `fresh frames analysed in the last ${PACE_WINDOW_SECONDS} s`,
                        `khung hình mới đã phân tích trong ${PACE_WINDOW_SECONDS} giây qua`,
                      )}
                    </strong>
                    <p role="status">
                      {tx(
                        `Waiting for ${MIN_ANALYSED_PER_SECOND} fresh analyses per second. Close other apps, then press Start when available.`,
                        `Cần phân tích trung bình ${MIN_ANALYSED_PER_SECOND} khung hình mới mỗi giây. Hãy đóng bớt ứng dụng rồi nhấn ghi khi nút khả dụng.`,
                      )}
                    </p>
                  </>
                )}
              </div>
            ) : (
              retryStart && (
                <p className="notice" role="alert" data-testid="retry-start">
                  {tx(
                    'The trial did not start. Hold still and press Start again when the button is available.',
                    'Chưa bắt đầu ghi. Giữ đầu yên và nhấn lại khi nút bắt đầu khả dụng.',
                  )}
                </p>
              )
            )}
            <span className="overline">{testInfo(lang, test).title}</span>
            {page === 'align' ? (
              <>
                <h1>{tx('Check eye positions', 'Kiểm tra vị trí mắt')}</h1>
                <p>
                  {tx(
                    'Centre the face in even light. The preview acts like a mirror. Confirm the labels from the participant’s perspective.',
                    'Đưa mặt vào giữa khung, chiếu sáng đều. Hình xem trước như trong gương. Kiểm tra nhãn theo phía của người thực hiện.',
                  )}
                </p>
                {test !== 'npc' ? (
                  <label>
                    {tx('Eyes to track', 'Mắt cần theo dõi')}
                    <select
                      data-testid="eye-mode"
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
                ) : (
                  <p className="notice">
                    {tx(
                      'NPC requires both eyes and a separate ruler.',
                      'NPC cần cả hai mắt và thước đo riêng.',
                    )}
                  </p>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    data-testid="mirrored-source"
                    checked={selection.inputMirrored}
                    onChange={(e) =>
                      change({ ...selection, inputMirrored: e.currentTarget.checked })
                    }
                  />
                  {tx(
                    'The camera source is already mirrored. Swap labels.',
                    'Nguồn camera đã đảo gương. Đổi nhãn hai bên.',
                  )}
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    data-testid="eye-confirm"
                    checked={confirmed}
                    disabled={!status?.stable}
                    onChange={(e) => confirm(e.currentTarget.checked)}
                  />
                  {tx(
                    'I checked each labelled eye by briefly covering it.',
                    'Tôi đã che lần lượt từng mắt để kiểm tra đúng nhãn.',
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
                          'Use only the left eye, even if both return.',
                          'Chỉ dùng mắt trái, kể cả khi thấy lại cả hai.',
                        )
                      : tx(
                          'Use only the right eye, even if both return.',
                          'Chỉ dùng mắt phải, kể cả khi thấy lại cả hai.',
                        )}
                  </label>
                )}
                {mode === 'both' && (
                  <label className="check">
                    <input
                      type="checkbox"
                      data-testid="full-check"
                      checked={full}
                      onChange={(e) => setFull(e.currentTarget.checked)}
                    />
                    {tx(
                      'Add five independent checks for screen mapping.',
                      'Thêm năm điểm kiểm tra độc lập để ánh xạ màn hình.',
                    )}
                  </label>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    data-testid="want-video"
                    checked={replay}
                    disabled={!canReplay()}
                    onChange={(e) => setReplay(e.currentTarget.checked)}
                  />
                  {canReplay()
                    ? tx(
                        'Keep a temporary silent clip for slow replay on this screen only. Leave off if tracking is interrupted under load.',
                        'Giữ tạm video không âm thanh để xem chậm trên màn hình này. Nếu máy bận và mất dấu mắt, hãy bỏ chọn khi thử lại.',
                      )
                    : tx(
                        'Temporary recording is unavailable on this browser.',
                        'Trình duyệt này không hỗ trợ ghi tạm.',
                      )}
                </label>
                <small>
                  {tx(
                    'Follow each dot. Moving or resizing the window restarts alignment. This technical preview cannot establish clinical accuracy.',
                    'Nhìn lần lượt từng chấm. Di chuyển hoặc đổi kích thước cửa sổ sẽ cần căn lại. Bản thử chưa xác minh độ chính xác lâm sàng.',
                  )}
                </small>
                <button
                  data-testid="calibrate"
                  disabled={!canStart}
                  onClick={() => begin('fixations')}
                >
                  {full
                    ? tx('Start 14 positions', 'Bắt đầu 14 điểm')
                    : tx('Start 9 positions', 'Bắt đầu 9 điểm')}
                  <ArrowRight />
                </button>
              </>
            ) : (
              check && (
                <>
                  <h1>{tx('Alignment summary', 'Kết quả căn mắt')}</h1>
                  <p role="status" data-testid="check-summary">
                    {checkCopy(lang, check)}
                  </p>
                  <p>{testInfo(lang, test).look}</p>
                  {check.result && !check.valid && !check.failedPoints && (
                    <label className="check">
                      <input
                        type="checkbox"
                        data-testid="allow-relative"
                        checked={relative}
                        onChange={(e) => setRelative(e.currentTarget.checked)}
                      />
                      {tx(
                        'Continue with relative movement only. No screen scores.',
                        'Tiếp tục với chuyển động tương đối. Không chấm theo màn hình.',
                      )}
                    </label>
                  )}
                  <div className="action-line">
                    {!check.failedPoints && (
                      <button
                        data-testid="begin-live"
                        aria-describedby={waitingForPace ? 'analysis-busy' : undefined}
                        disabled={
                          !canStart || waitingForPace || (full && !check.valid && !relative)
                        }
                        onClick={() => begin('test')}
                      >
                        <Video />
                        {tx('Start technical trial', 'Ghi thử kỹ thuật')}
                      </button>
                    )}
                    <button
                      className="secondary"
                      data-testid="redo-check"
                      onClick={() => {
                        setRetryStart(false);
                        setCheck(null);
                        setPage('align');
                      }}
                    >
                      <RotateCcw />
                      {tx('Repeat alignment', 'Căn lại mắt')}
                    </button>
                  </div>
                </>
              )
            )}
            <a
              className="review-link"
              href="https://vestibular-review.little-crater.workers.dev/"
              target="_blank"
              rel="noreferrer"
              onClick={() => leave()}
            >
              {tx('Use the separate simulation with a code', 'Mở mô phỏng riêng bằng mã')}
            </a>
          </main>
        )}
        {page === 'fixations' && source && (
          <Fixations
            stream={source}
            mode={mode}
            full={full}
            test={test}
            lang={lang}
            abort={leave}
            cancel={() => leave()}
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
            scenario="complete"
            cancel={() => leave()}
            finish={() => void finish()}
            live={{
              start,
              frame: (sample) => {
                take.current?.display.push(sample);
              },
              abort: () => leave('interrupted'),
            }}
          />
        )}
        {(page === 'test' || page === 'fixations') && (
          <div
            data-testid="live-status"
            className={'live-status ' + (status?.stable ? 'steady' : '')}
            aria-live="off"
          >
            {hint}
          </div>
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
