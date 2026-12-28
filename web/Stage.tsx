import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { testInfo } from '../src/clinic/copy';
import { type DisplaySample, stimulusAt } from '../src/clinic/assessment';
import { RECORD_MS } from '../src/clinic/protocols';
import type { ClinicTestId, Lang } from '../src/clinic/types';
import type { Scenario } from '../src/clinic/simulation';

const READY_MS = 3000;
type Props = {
  lang: Lang;
  test: ClinicTestId;
  scenario?: Scenario;
  sampleSignal?: (elapsed: number) => boolean;
  cancel: () => void;
  finish: () => void;
  live?: {
    stageHeader: ReactNode;
    start: (clock: number, width: number) => boolean;
    frame: (sample: DisplaySample) => void;
    abort: () => void;
  };
};

export function Stage({ lang, test, scenario, sampleSignal, cancel, finish, live }: Props) {
  const vi = lang === 'vi';
  const txt = (en: string, vn: string) => (vi ? vn : en);
  const [paused, setPaused] = useState(false);
  const [restart, setRestart] = useState(0);
  const [elapsed, setElapsed] = useState(-READY_MS);
  const [resized, setResized] = useState(false);
  const mark = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLProgressElement>(null);
  const elapsedRef = useRef(-READY_MS);
  const size = useRef({ width: 0, height: 0 });
  const handlers = useRef({ finish, cancel, live });
  useEffect(() => {
    handlers.current = { finish, cancel, live };
  }, [finish, cancel, live]);
  useEffect(() => {
    const area = board.current!;
    const { clientWidth: width, clientHeight: height } = area;
    if (paused) {
      // A turn or resize during a pause must not silently change the target coordinates.
      const requireRestart = () => setResized(true);
      const watcher = new ResizeObserver(() => {
        if (size.current.width !== area.clientWidth || size.current.height !== area.clientHeight)
          requireRestart();
      });
      watcher.observe(area);
      window.addEventListener('orientationchange', requireRestart);
      return () => {
        watcher.disconnect();
        window.removeEventListener('orientationchange', requireRestart);
      };
    }
    size.current = { width, height };
    let start = performance.now() - elapsedRef.current;
    let shown = -Infinity,
      handle = 0,
      stopped = false,
      begun = false;
    const pause = (changed = false) => {
      if (stopped) return;
      stopped = true;
      if (handlers.current.live) {
        handlers.current.live.abort();
        return;
      }
      setResized(changed);
      setPaused(true);
    };
    const hidden = () => {
      if (document.hidden) pause();
    };
    const changed = () => {
      if (area.clientWidth !== width || area.clientHeight !== height) pause(true);
    };
    const orientation = () => pause(true);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        pause();
      }
    };
    const observer = new ResizeObserver(changed);
    observer.observe(area);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('orientationchange', orientation);
    window.addEventListener('pagehide', hidden);
    window.addEventListener('keydown', key);
    const tick = (clock: number) => {
      if (stopped) return;
      if (document.hidden) {
        pause();
        return;
      }
      let t = clock - start;
      const endpoint = handlers.current;
      if (t >= 0 && !begun) {
        begun = true;
        if (elapsedRef.current < 0) {
          start = clock;
          t = 0;
        }
        if (endpoint.live && !endpoint.live.start(start, width)) {
          stopped = true;
          return;
        }
      }
      // A display callback can arrive after its scheduled presentation time.
      // Never register a late camera target past the recording window.
      if (t >= RECORD_MS || (endpoint.live && performance.now() - start >= RECORD_MS)) {
        stopped = true;
        endpoint.finish();
        return;
      }
      elapsedRef.current = t;
      if (t >= 0) {
        const p = stimulusAt(test, t);
        if (mark.current) {
          mark.current.style.visibility = 'visible';
          if (test === 'okn')
            mark.current.style.transform =
              'translateX(' + (p.stripe === 'left' ? -1 : 1) * p.phase * 48 + 'px)';
          else
            mark.current.style.transform =
              'translate(' + (p.x * width - 10) + 'px,' + (p.y * height - 10) + 'px)';
        }
        endpoint.live?.frame({
          x: p.x,
          y: p.y,
          stripe: p.stripe,
          tMs: Math.max(t, performance.now() - start),
          requestedMs: t,
        });
      }
      if (progress.current) progress.current.value = Math.max(0, t);
      // The camera timer, countdown and NPC direction change on whole
      // seconds. The target, progress and timing evidence still use every
      // actual display callback, including late callbacks.
      const step = Math.floor(t / (endpoint.live ? 1000 : 100));
      if (step !== shown) {
        shown = step;
        setElapsed(t);
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(handle);
      observer.disconnect();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('orientationchange', orientation);
      window.removeEventListener('pagehide', hidden);
      window.removeEventListener('keydown', key);
    };
  }, [test, paused, restart]);
  const retry = () => {
    elapsedRef.current = -READY_MS;
    setElapsed(-READY_MS);
    setPaused(false);
    setResized(false);
    setRestart((v) => v + 1);
  };
  const restartControl = (
    <button onClick={retry} data-testid="restart">
      <RotateCcw aria-hidden="true" />
      {txt('Restart', 'Làm lại')}
    </button>
  );
  const ready = elapsed < 0;
  const visible = sampleSignal?.(Math.max(0, elapsed)) ?? false;
  return (
    <main tabIndex={-1} className="stage" aria-label={testInfo(lang, test).title}>
      {live ? (
        live.stageHeader
      ) : (
        <header>
          <strong>{testInfo(lang, test).title}</strong>
          <span className="stage-mode">{txt('Simulation', 'Mô phỏng')}</span>
        </header>
      )}
      <div className="stage-board" ref={board} data-testid="board">
        {test !== 'npc' && (
          <div
            ref={mark}
            key={restart}
            aria-hidden="true"
            className={test === 'okn' ? 'stripes' : 'dot'}
            hidden={paused}
          />
        )}
        {paused ? (
          <div className="step-message" role="status">
            <strong>{txt('Paused', 'Đã tạm dừng')}</strong>
            {resized ? (
              <p>
                {txt(
                  'Screen size changed. Restart this test.',
                  'Màn hình đã đổi kích thước. Hãy làm lại bài này.',
                )}
              </p>
            ) : (
              restartControl
            )}
          </div>
        ) : ready ? (
          <div className="step-message" role="status">
            <b>{Math.min(3, Math.ceil(-elapsed / 1000))}</b>
            <p>{txt('Get ready', 'Chuẩn bị')}</p>
          </div>
        ) : test === 'npc' ? (
          <div className="step-message">
            <strong>
              {live
                ? elapsed < 5000
                  ? txt('Move closer', 'Đưa lại gần')
                  : txt('Move away', 'Đưa ra xa')
                : elapsed < 5000
                  ? txt('Target approaching', 'Mục tiêu lại gần')
                  : txt('Target receding', 'Mục tiêu ra xa')}
            </strong>
          </div>
        ) : null}
      </div>
      <progress
        ref={live ? progress : undefined}
        aria-label={txt('Test progress', 'Tiến độ bài')}
        value={live ? 0 : Math.max(0, elapsed)}
        max={RECORD_MS}
      />
      <footer>
        <output aria-live="off">
          <span className="timer">{Math.ceil((RECORD_MS - Math.max(elapsed, 0)) / 1000)} s</span>
          {!live && scenario !== 'complete' && (
            <span style={{ visibility: ready || visible ? 'hidden' : 'visible' }}>
              {txt('No signal', 'Mất tín hiệu')}
            </span>
          )}
        </output>
        {paused && resized && restartControl}
        {!resized && !live && (
          <button onClick={() => setPaused(!paused)} data-testid="pause">
            {paused ? <Play /> : <Pause />}
            {paused ? txt('Resume', 'Tiếp tục') : txt('Pause', 'Tạm dừng')}
          </button>
        )}
        <button className="stage-stop" onClick={cancel} data-testid="cancel">
          <X />
          {live ? txt('Stop measurement', 'Dừng đo') : txt('Stop', 'Dừng')}
        </button>
      </footer>
    </main>
  );
}
