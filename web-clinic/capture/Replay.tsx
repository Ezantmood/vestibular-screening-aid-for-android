import { useEffect, useRef, useState } from 'react';
import { Trash2, Pause, Play } from 'lucide-react';
import { marker } from '../../src/camera/landmarkFrame';
import { tr } from '../../web/ui';
import type { Lang } from '../../src/clinic/types';
import { freshAnalysis } from './measurement';
import type { Tape } from './liveStream';

type Mark = NonNullable<ReturnType<typeof marker>>;
type Moment = { ms: number; points: Mark[] };
export type ReplayData = { clip: Blob; mirror: boolean; moments: Moment[] };

function replayType() {
  if (typeof MediaRecorder === 'undefined') return;
  return ['video/webm;codecs=vp8', 'video/mp4', 'video/webm'].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
}
export function canReplay() {
  return !!replayType();
}
export class TemporaryVideo {
  private recorder: MediaRecorder;
  private pieces: Blob[] = [];
  private finished: Promise<Blob | null>;
  private resolve: (clip: Blob | null) => void = () => {};
  private discarded = false;
  private started = false;
  constructor(stream: MediaStream) {
    if (stream.getAudioTracks().length) throw Error('Only silent camera video is supported');
    const mimeType = replayType();
    if (!mimeType) throw Error('Recorder unavailable');
    const recorder = new MediaRecorder(stream, { mimeType });
    this.recorder = recorder;
    this.finished = new Promise((resolve) => {
      this.resolve = resolve;
    });
    recorder.ondataavailable = (e) => {
      if (!this.discarded && e.data.size) this.pieces.push(e.data);
    };
    recorder.onerror = () => this.discard();
    recorder.onstop = () => {
      this.resolve(
        !this.discarded && this.pieces.length
          ? new Blob(this.pieces, { type: this.pieces[0].type || mimeType })
          : null,
      );
      this.pieces = [];
    };
  }
  // Construction can initialise a codec synchronously. Only start the
  // recorder after the countdown and the final eye/geometry checks.
  start() {
    if (this.discarded || this.started) throw Error('Recorder unavailable');
    this.started = true;
    this.recorder.start();
  }
  discard() {
    this.discarded = true;
    this.pieces = [];
    this.resolve(null);
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      // A codec error must never prevent releasing the camera and its workers.
    }
  }
  async finish() {
    if (this.discarded || !this.started) {
      this.discard();
      return null;
    }
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      this.discard();
      return null;
    }
    const timer = setTimeout(() => this.discard(), 3000);
    try {
      const file = await this.finished;
      return this.discarded ? null : file;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function replayData(
  clip: Blob,
  tape: Tape,
  width: number,
  height: number,
  mirror: boolean,
): ReplayData {
  const first = tape.frames[0]?.decodedPtsUs ?? 0;
  const moments = tape.frames.map((f) => ({
    ms: (f.decodedPtsUs - first) / 1000,
    points:
      freshAnalysis(f) && f.eyes
        ? f.eyes.flatMap((eye) => marker(eye, width, height, mirror) ?? [])
        : [],
  }));
  return { clip, moments, mirror };
}
export function trail(moments: Moment[], ms: number) {
  const index = moments.findIndex((x) => x.ms >= ms);
  const after = index < 0 ? moments.length - 1 : index;
  const closest =
    after > 0 && Math.abs(ms - moments[after - 1].ms) < Math.abs(moments[after].ms - ms)
      ? after - 1
      : after;
  const current = moments[closest];
  if (!current || Math.abs(current.ms - ms) > 45) return [];
  return current.points.map((p) => {
    const path = [p];
    for (let i = closest - 1; i >= 0 && current.ms - moments[i].ms <= 230; i--) {
      if (moments[i + 1].ms - moments[i].ms > 45) break;
      const point = moments[i].points.find((m) => m.eyeSide === p.eyeSide);
      if (!point) break;
      path.unshift(point);
    }
    return { p, path };
  });
}

export function Replay({
  data,
  lang,
  remove,
}: {
  data: ReplayData;
  lang: Lang;
  remove: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [rate, setRate] = useState(0.25);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const tx = tr(lang);
  useEffect(() => {
    const elem = ref.current!;
    const url = URL.createObjectURL(data.clip);
    elem.src = url;
    elem.defaultPlaybackRate = 0.25;
    elem.playbackRate = 0.25;
    let id = 0;
    const tick = () => {
      setMs(elem.currentTime * 1000);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      elem.pause();
      elem.removeAttribute('src');
      elem.load();
      URL.revokeObjectURL(url);
    };
  }, [data]);
  return (
    <section className="sheet stack" data-testid="replay">
      <div className="line">
        <h2>{tx('Temporary replay', 'Xem chậm tạm thời')}</h2>
        <button className="plain" data-testid="erase-video" onClick={remove}>
          <Trash2 />
          {tx('Delete video', 'Xóa video')}
        </button>
      </div>
      <div className="review-video">
        <video
          ref={ref}
          muted
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          playsInline
          disablePictureInPicture
          controlsList="nodownload noremoteplayback nofullscreen"
          onError={() => setError(true)}
          aria-label={tx('Silent test recording', 'Lượt ghi không âm thanh')}
          className={data.mirror ? 'mirror' : ''}
        />
        {!error && (
          <svg
            className="trail"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {trail(data.moments, ms).map(({ p, path }) => {
              const color = '#83f4df';
              const points = path.map((s) => [s.x * 1000, s.y * 1000].join(',')).join(' ');
              return (
                <g key={p.eyeSide}>
                  <polyline
                    points={points}
                    fill="none"
                    stroke="#052c2c"
                    strokeWidth="5"
                    vectorEffect="non-scaling-stroke"
                  />
                  <polyline
                    points={points}
                    fill="none"
                    stroke={color}
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={p.x * 1000}
                    y={p.y * 1000 - 18}
                    textAnchor="middle"
                    fontSize="31"
                    fontWeight="700"
                    fill={color}
                    stroke="#072f34"
                    strokeWidth="5"
                    paintOrder="stroke"
                  >
                    {p.eyeSide === 'left' ? tx('L', 'T') : tx('R', 'P')}
                  </text>
                  {['#052c2c', color].map((stroke, index) => (
                    <circle
                      key={stroke}
                      cx={p.x * 1000}
                      cy={p.y * 1000}
                      r="10"
                      fill="none"
                      stroke={stroke}
                      strokeWidth={index === 0 ? 4 : 2}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {!error && (
        <div className="action-line replay-control">
          <button
            data-testid="play-clip"
            onClick={() => {
              const el = ref.current;
              if (!el) return;
              if (playing) el.pause();
              else void el.play().catch(() => setError(true));
            }}
          >
            {playing ? <Pause /> : <Play />}
            {playing ? tx('Pause', 'Tạm dừng') : tx('Play', 'Phát')}
          </button>
          <output aria-live="off">{(ms / 1000).toFixed(1)} s</output>
          <input
            type="range"
            min="0"
            max={Math.max(1, data.moments.at(-1)?.ms ?? 10000)}
            step="1"
            value={Math.round(ms)}
            aria-label={tx('Replay position', 'Vị trí phát')}
            onChange={(e) => {
              const time = Number(e.currentTarget.value);
              const el = ref.current;
              if (el) {
                el.currentTime = time / 1000;
                setMs(time);
              }
            }}
          />
        </div>
      )}
      {error ? (
        <p role="alert">
          {tx(
            'The browser could not play this recording.',
            'Trình duyệt không phát được bản ghi này.',
          )}
        </p>
      ) : (
        <label>
          {tx('Playback speed', 'Tốc độ phát')}
          <select
            data-testid="speed"
            value={rate}
            onChange={(e) => {
              const speed = Number(e.currentTarget.value);
              setRate(speed);
              if (ref.current) ref.current.playbackRate = speed;
            }}
          >
            {[0.25, 0.5, 1].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </label>
      )}
      <small>
        {tx(
          'Estimated alignment. Both eyes are marked in mint, L for left and R for right. Leaving this result, hiding the tab or waiting two minutes discards the clip.',
          'Đồng bộ ước tính. Cả hai mắt được đánh dấu xanh ngọc, T là mắt trái và P là mắt phải. Video tự xóa khi rời kết quả này, ẩn thẻ hoặc sau hai phút.',
        )}
      </small>
    </section>
  );
}
