import { useEffect, useRef, useState } from 'react';
import { Pause, X } from 'lucide-react';
import { testInfo } from '../../src/clinic/copy';
import type { ClinicTestId, Lang } from '../../src/clinic/types';
import type { EyeMode } from '../../src/camera/landmarkFrame';
import {
  CALIBRATION_POLICY,
  sameCalibrationContext,
} from '../../src/eyetracking/calibration/calibration';
import {
  CALIBRATION_TARGETS,
  CALIBRATION_TAKE_SECONDS,
} from '../../src/eyetracking/calibration/protocol';
import type { CalibrationTake } from '../../src/eyetracking/calibration/types';
import { TEST_POLICY } from '../../src/tests/metrics/quality';
import { tr } from '../../web/ui';
import { checkFixations, contextFor, hold, type Check } from './calibration';
import type { LiveStream, LiveFailure } from './liveStream';

type Props = {
  stream: LiveStream;
  test: ClinicTestId;
  lang: Lang;
  mode: EyeMode;
  full: boolean;
  abort: (reason: LiveFailure) => void;
  cancel: () => void;
  finish: (result: Check) => void;
};

export function Fixations({ stream, test, lang, mode, full, abort, cancel, finish }: Props) {
  const tx = tr(lang);
  const ref = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(-1);
  const length = full ? CALIBRATION_TARGETS.length : 9;
  const callbacks = useRef({ abort, finish });
  useEffect(() => {
    callbacks.current = { abort, finish };
  }, [abort, finish]);
  useEffect(() => {
    let running = true,
      handle = 0;
    const board = ref.current!;
    const mark = dot.current!;
    const fail = (reason: LiveFailure) => {
      if (!running || stream.signal.aborted) return;
      running = false;
      callbacks.current.abort(reason);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fail('interrupted');
    };
    const takes: CalibrationTake[] = [];
    const settleMs = CALIBRATION_POLICY.settleUs / 1000 + 25;
    const holdMs = CALIBRATION_TAKE_SECONDS * 1000;
    function start() {
      const context = contextFor(stream, board);
      if (context.viewportHeight < 100 || context.viewportWidth < 140) {
        fail('geometry');
        return;
      }
      let i = -1;
      let shown = performance.now(),
        recording: number | null = null;
      const tick = () => {
        if (!running || stream.signal.aborted) return;
        try {
          if (document.hidden) {
            fail('interrupted');
            return;
          }
          if (!sameCalibrationContext(contextFor(stream, board, context), context)) {
            fail('geometry');
            return;
          }
          const now = performance.now();
          if (i < 0 && now - shown >= 1300) next();
          else if (i >= 0 && recording === null && now - shown >= settleMs) {
            // A busy detector may still be recovering when the target settles.
            // Wait only BEFORE the fixed hold. Never pause, trim or join samples.
            const cue = stream.tracking();
            if (cue.hint === 'MULTIPLE') return fail('multiple');
            if (now - shown > settleMs + 3000) return fail('alignment');
            if (cue.stable) {
              recording = now;
              stream.begin(now);
            }
          } else if (recording !== null && now - recording >= holdMs) {
            // Never count a suspended tab as an extended stationary hold.
            if (now - recording - holdMs > TEST_POLICY.maxPresentationGapMs) return fail('clock');
            const tape = stream.end();
            const released = performance.now();
            takes.push(hold(i, mode, tape, shown, recording, now, released));
            recording = null;
            if (i + 1 === length) {
              const result = checkFixations(takes, context, mode);
              running = false;
              callbacks.current.finish(result);
              return;
            }
            next();
          }
          handle = requestAnimationFrame(tick);
        } catch {
          fail('geometry');
        }
      };
      function next() {
        const target = CALIBRATION_TARGETS[++i];
        setIndex(i);
        mark.style.transform =
          'translate(' +
          (target.x * context.viewportWidth - 10) +
          'px,' +
          (target.y * context.viewportHeight - 10) +
          'px)';
        mark.style.visibility = 'visible';
        shown = performance.now();
      }
      handle = requestAnimationFrame(tick);
    }
    window.addEventListener('keydown', key);
    handle = requestAnimationFrame(() => {
      try {
        start();
      } catch {
        fail('geometry');
      }
    });
    return () => {
      running = false;
      cancelAnimationFrame(handle);
      window.removeEventListener('keydown', key);
    };
  }, [length, mode, stream]);
  return (
    <main className="stage" tabIndex={-1} aria-label={tx('Eye alignment', 'Căn mắt')}>
      <header>
        <strong>{testInfo(lang, test).title}</strong>
        <span>{tx('Align', 'Căn mắt')}</span>
      </header>
      <div className="stage-board" data-testid="alignment" ref={ref}>
        <div ref={dot} className="dot" aria-hidden="true" />
        {index < 0 && (
          <div className="step-message">
            <strong>{tx('Look at each dot', 'Nhìn từng chấm')}</strong>
          </div>
        )}
      </div>
      <progress max={length} value={index + 1} aria-label={tx('Positions', 'Các vị trí')} />
      <footer>
        <output aria-live="off">
          <span className="timer">
            {index + 1}/{length}
          </span>
        </output>
        <button onClick={() => abort('interrupted')} data-testid="pause">
          <Pause />
          {tx('Pause', 'Tạm dừng')}
        </button>
        <button onClick={cancel} data-testid="cancel">
          <X />
          {tx('Cancel', 'Hủy')}
        </button>
      </footer>
    </main>
  );
}
