import { Download } from 'lucide-react';
import type { Lang } from '../../src/clinic/types';
import { tr } from '../../web/ui';
import { fpsText } from '../strings';
import type { Status } from './liveStream';

type Props = {
  lang: Lang;
  status: Status;
  size: { width: number; height: number };
  facing?: string;
};

// Explicit fields only. Do not pass a track, device name, ID, face, account
// or patient reference to a file that might be forwarded for troubleshooting.
export function Timing({ status, size, lang, facing }: Props) {
  const tx = tr(lang);
  const e = status.measured;
  const analysisFps =
    e.elapsedMs > 0 ? (Math.max(0, status.analysed - 1) * 1000) / e.elapsedMs : null;
  const ready = e.elapsedMs >= 10000;
  const save = () => {
    if (!ready) return;
    const record = {
      format: 'vestibular-browser-timing-1',
      scope: 'technical preview only',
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
        'Observations include preview frames. Only analysed frames can be checked for visually repeated content. Display callbacks cannot verify sensor speed. No certification of exposure timing or encoded video rate.',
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
  return (
    <details className="camera-timing">
      <summary data-testid="preview-timing">{tx('Frame timing', 'Thời gian khung hình')}</summary>
      <div>
        <small>
          {tx(
            'Configured / observed / analysed per second',
            'Cấu hình / quan sát / phân tích mỗi giây',
          )}
        </small>
        <strong>{[e.configured, e.received, analysisFps].map(fpsText).join(' / ')}</strong>
        <small>
          {tx(
            'Counts since the preview opened. A timing file has no images, names or device IDs. The sensor and recorded video rate remain unverified.',
            'Tính từ khi mở camera. Tệp chỉ gồm số liệu kỹ thuật, không có ảnh, tên hoặc mã thiết bị. Chưa xác nhận tốc độ cảm biến và video ghi.',
          )}
        </small>
        <button className="secondary" data-testid="save-timing" disabled={!ready} onClick={save}>
          <Download />
          {ready
            ? tx('Save timing file', 'Tải số liệu')
            : tx('Available after 10 s', 'Có sau 10 giây')}
        </button>
      </div>
    </details>
  );
}
