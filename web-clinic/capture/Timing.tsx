import { Activity, Download, Square } from 'lucide-react';
import type { Lang } from '../../src/clinic/types';
import { tr } from '../../web/ui';
import { fpsText, analysisRateText } from '../strings';
import { PACE_REQUIRED, STALE_ANALYSIS_MS, type Status } from './liveStream';

type Props = {
  lang: Lang;
  status: Status;
  size: { width: number; height: number };
  facing?: string;
  toggle?: () => void;
};

// Explicit fields only. Do not pass a track, device name, ID, face, account
// or patient reference to a file that might be forwarded for troubleshooting.
export function Timing({ status, size, lang, facing, toggle }: Props) {
  const tx = tr(lang);
  const e = status.measured;
  const analysisFps =
    e.elapsedMs > 0 ? (Math.max(0, status.analysed - 1) * 1000) / e.elapsedMs : null;
  const check = status.diagnostic;
  const active = !!check && check.phase !== 'complete';
  const ready = e.elapsedMs >= 10000 && !active && !!status.previewStats;
  const fresh = e.elapsedMs > 0 ? (Math.max(0, status.freshCount - 1) * 1000) / e.elapsedMs : null;
  const save = () => {
    if (!ready) return;
    const build = document.querySelector<HTMLMetaElement>('meta[name=clinic-build]')?.content;
    const record = {
      clientBuild: build && /^[a-f0-9]{16}$/.test(build) ? build : null,
      format: 'vestibular-browser-timing-1',
      scope: 'technical preview only',
      sensorFps: null,
      previewTiming: status.previewStats,
      freshAnalyses: status.freshCount,
      freshAnalysesPerSecond: fresh,
      comparison: check?.phase === 'complete' ? check.windows : undefined,
      detectorControl: check?.phase === 'complete' ? check.channel : undefined,
      continuousTracking: status.continuous,
      hardwareVerified: false,
      source: e.path,
      lens: facing === 'user' || facing === 'environment' ? facing : 'unknown',
      width: size.width,
      height: size.height,
      requestedFps: e.requested,
      configuredFps: e.configured,
      observedFps: e.received,
      mediaCadenceFps: e.mediaCadence,
      durationMs: e.elapsedMs,
      distinctFramesAfterKnownRepeats: e.frames,
      rejectedOrRepeated: e.duplicates,
      repeatedThumbnails: status.sameImages,
      framesAnalysed: status.analysed,
      analysedPerSecond: analysisFps,
      intervalsAbove12_5ms: e.gaps,
      longestIntervalMs: e.longestGapMs,
      targetStatus: e.result === 'below-target' ? 'below-target' : 'unconfirmed',
      limitations:
        'Preview totals include any requested input-only intervals. Marker delays cover up to 600 recent distinct frames submitted to the display. Recovery starts at the first clear frame of a stable sequence. Dot durations include retries. The separate windows use their own elapsed times. Observations include preview frames. Only analysed frames can be checked for visually repeated content. Display callbacks cannot verify sensor speed. No certification of exposure timing or encoded video rate.',
    };
    const uri = URL.createObjectURL(
      new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = uri;
    a.download = 'vestibular-camera-timing.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(uri), 30000);
  };
  const untracked = check?.windows[0],
    tracked = check?.windows[1];
  const observed = tracked?.tracking;
  const interrupted =
    untracked &&
    tracked &&
    observed &&
    Math.max(
      untracked.longestDeliveryGapMs,
      tracked.longestDeliveryGapMs,
      observed.longestFreshGapMs,
      observed.latencyMaxMs ?? 0,
    ) > STALE_ANALYSIS_MS;
  return (
    <section className="camera-timing">
      <div>
        <small>
          {tx('Since opening', 'Từ khi mở camera')} | {size.width} × {size.height}
        </small>
        <dl>
          {[
            [tx('Requested', 'Yêu cầu'), fpsText(e.requested)],
            [tx('Configured', 'Cấu hình'), fpsText(e.configured)],
            [
              e.path === 'video-presentation'
                ? tx('Display callbacks', 'Khung hiển thị')
                : tx('Received by browser', 'Trình duyệt nhận'),
              fpsText(e.received),
            ],
            [tx('Media timeline', 'Theo mốc video'), fpsText(e.mediaCadence)],
            [
              tx('Fresh analyses', 'Phân tích mới'),
              analysisRateText(Math.max(0, status.freshCount - 1), e.elapsedMs),
            ],
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value === '—' ? value : value + ' FPS'}</dd>
            </div>
          ))}
        </dl>
        {status.previewStats?.marker.p95Ms != null && (
          <small>
            {tx(
              'Frame to marker (median / P95)',
              'Từ lúc nhận ảnh đến khi vẽ tâm (trung vị / P95)',
            )}{' '}
            {Math.round(status.previewStats.marker.medianMs ?? 0)} /{' '}
            {Math.round(status.previewStats.marker.p95Ms)} ms
            <br />
            {tx('Marker updates', 'Số lần cập nhật dấu tâm')} {status.previewStats.markerUpdates}
            <br />
            {tx('Frames with usable eye signal', 'Khung có tín hiệu mắt dùng được')}{' '}
            {status.previewStats.usableSamples}
            {status.previewStats.recovery.p95Ms !== null && (
              <>
                <br />
                {tx(
                  'From first clear frame to stable tracking (P95)',
                  'Từ ảnh rõ đầu tiên đến mắt ổn định (P95)',
                )}{' '}
                {Math.round(status.previewStats.recovery.p95Ms)} ms
              </>
            )}
            {status.previewStats.completedDots.count > 0 && (
              <>
                <br />
                {tx('Positions completed / repeated holds', 'Số chấm đã xong / lần ghi lại')}{' '}
                {status.previewStats.completedDots.count} / {status.previewStats.repeatedHolds}
                <br />
                {tx(
                  'Time per position including retries (median)',
                  'Thời gian mỗi chấm kể cả ghi lại (trung vị)',
                )}{' '}
                {Math.round(status.previewStats.completedDots.medianMs!)} ms
              </>
            )}
          </small>
        )}
        <small>
          {tx(
            'The 120 FPS target requires source verification. Timing files contain no video, names or device IDs.',
            'Mốc 120 FPS cần được xác minh từ nguồn. Tệp không có hình ảnh, tên hoặc mã thiết bị.',
          )}
        </small>
        {active ? (
          <p role="status" data-testid="probe-progress">
            {check.phase === 'input'
              ? tx('1/2 | Input only', '1/2 | Chỉ nhận hình')
              : tx('2/2 | Eye tracking on', '2/2 | Phân tích mắt')}
            {' | '}
            {check.remaining} s
          </p>
        ) : untracked && tracked ? (
          <div data-testid="probe-result">
            <strong>{tx('Input only | with tracking', 'Chỉ nhận hình | có phân tích mắt')}</strong>
            <p>{[untracked.observedFps, tracked.observedFps].map(fpsText).join(' | ')} FPS</p>
            <p>
              {tx('Fresh analyses per second', 'Số phân tích mới mỗi giây')}{' '}
              {observed ? analysisRateText(observed.fresh, tracked.elapsedMs) : '—'}
            </p>
            {observed && (interrupted || observed.fewestFreshInTwoSeconds < PACE_REQUIRED) && (
              <p role="status" data-testid="probe-warning">
                {interrupted
                  ? tx('Tracking was interrupted.', 'Đã phát hiện gián đoạn.')
                  : tx('Tracking was too slow.', 'Phân tích chưa đủ nhanh.')}{' '}
                {tx('Lowest 2 s count', 'Số khung thấp nhất trong 2 giây')}{' '}
                {observed.fewestFreshInTwoSeconds}/{PACE_REQUIRED}.
              </p>
            )}
          </div>
        ) : (
          toggle && (
            <small>
              {tx(
                'Compare 10 s of input alone with 10 s of eye tracking on this camera.',
                'So sánh 10 giây chỉ nhận hình với 10 giây có phân tích mắt trên cùng camera.',
              )}
            </small>
          )
        )}
        <div className="timing-actions">
          {toggle && (
            <button type="button" data-testid="run-probe" className="secondary" onClick={toggle}>
              {active ? <Square /> : <Activity />}
              {active
                ? tx('Stop check', 'Dừng kiểm tra')
                : tx('Check for 20 s', 'Kiểm tra 20 giây')}
            </button>
          )}
          {!active && (
            <button
              className="secondary"
              data-testid="save-timing"
              disabled={!ready}
              onClick={save}
            >
              <Download />
              {ready
                ? tx('Save timing file', 'Tải số liệu')
                : tx('Available after 10 s', 'Có sau 10 giây')}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
