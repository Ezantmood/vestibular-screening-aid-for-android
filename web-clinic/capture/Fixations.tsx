import { type ReactNode, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Lang } from '../../src/clinic/types';
import type { EyeMode } from '../../src/camera/landmarkFrame';
import {
  CALIBRATION_POLICY,
  sameCalibrationContext,
} from '../../src/eyetracking/calibration/calibration';
import {
  CALIBRATION_TARGETS,
  CALIBRATION_TAKE_SECONDS,
} from '../../src/eyetracking/calibration/protocol';
import {
  CHECK_INDICES,
  assessDot,
  sameFraming,
  validateQuickCheck,
  withinSession,
  type FaceBox,
} from '../../src/eyetracking/calibration/session';
import type { CalibrationTake } from '../../src/eyetracking/calibration/types';
import { TEST_POLICY } from '../../src/tests/metrics/quality';
import { tr } from '../../web/ui';
import { checkFixations, contextFor, hold, selectedSides, type Check } from './calibration';
import type { LiveStream, LiveFailure } from './liveStream';

type Props = {
  stream: LiveStream;
  stageHeader: ReactNode;
  lang: Lang;
  mode: EyeMode;
  full: boolean;
  previous?: Check;
  recalibrate: () => void;
  abort: (reason: LiveFailure) => void;
  cancel: () => void;
  finish: (result: Check) => void;
};
type Phase = 'intro' | 'settle' | 'wait' | 'record' | 'check' | 'reposition';

export function Fixations({
  stream,
  stageHeader,
  lang,
  mode,
  full,
  previous,
  recalibrate,
  abort,
  cancel,
  finish,
}: Props) {
  const tx = tr(lang);
  const ref = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(-1);
  const [phase, setPhase] = useState<Phase>('intro');
  const length = previous ? CHECK_INDICES.length : full ? CALIBRATION_TARGETS.length : 9;
  const callbacks = useRef({ abort, finish, recalibrate });
  useEffect(() => {
    callbacks.current = { abort, finish, recalibrate };
  }, [abort, finish, recalibrate]);
  useEffect(() => {
    let running = true,
      handle = 0;
    const board = ref.current!,
      mark = dot.current!;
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
    const sides = selectedSides(mode);
    function start() {
      const context = contextFor(stream, board, previous?.context);
      const created = Date.now();
      if (context.viewportHeight < 100 || context.viewportWidth < 140) return fail('geometry');
      const replace = () => {
        running = false;
        stream.alignmentEnded();
        callbacks.current.recalibrate();
      };
      if (
        previous &&
        (!previous.valid ||
          !previous.result ||
          mode !== 'both' ||
          !withinSession(previous.result.createdAtMs, created) ||
          !sameCalibrationContext(context, previous.context))
      )
        return replace();
      stream.alignmentStarted();
      let i = -1,
        shown = performance.now(),
        beganDot = shown,
        recording: number | null = null;
      let anchor: FaceBox | undefined = previous?.result?.models.left?.referenceRoi;
      let interrupted = false,
        qualityRetries = 0,
        missingCoverage = 0;
      let state: Phase = 'intro';
      const change = (v: Phase) => {
        if (state !== v) {
          state = v;
          setPhase(v);
        }
      };
      const position = () => (previous ? CHECK_INDICES[i] : i);
      const next = () => {
        i++;
        qualityRetries = 0;
        setIndex(i);
        const target = CALIBRATION_TARGETS[position()];
        mark.style.transform =
          'translate(' +
          (target.x * context.viewportWidth - 10) +
          'px,' +
          (target.y * context.viewportHeight - 10) +
          'px)';
        mark.style.visibility = 'visible';
        shown = performance.now();
        beganDot = shown;
        change('settle');
      };
      const retry = () => {
        stream.retryDot();
        recording = null;
        interrupted = false;
        shown = performance.now();
        change('wait');
      };
      // Wait for the fixed hold to close, then decide once. No second tick
      // can commit the same dot while the last worker reply is outstanding.
      const complete = async (start: number, end: number) => {
        change('check');
        const tape = await stream.finishDot(end);
        if (!running || stream.signal.aborted) return;
        if (document.hidden) return fail('interrupted');
        if (!sameCalibrationContext(contextFor(stream, board, context), context))
          return fail('geometry');
        const take = hold(position(), mode, tape, shown, start, end, performance.now());
        const evaluation = assessDot(take, sides);
        if (evaluation === 'clock') return fail('clock');
        const usable = evaluation === 'complete';
        // Low-rate hardware may never support a fitted map. Retry coverage
        // once, then retain only direct observations for explicit relative use.
        if (
          interrupted ||
          evaluation === 'retry' ||
          ((full || previous) && !usable && missingCoverage < 2 && qualityRetries++ === 0)
        ) {
          retry();
          return;
        }
        // Several weak holds indicate a sustained rate limit. Keep checking
        // direct signal at every position, without doubling every remaining
        // hold on slow hardware. Such a sequence still fails the fit gates.
        if (!usable) missingCoverage++;
        stream.noteCompletedDot(beganDot, performance.now());
        takes.push(take);
        recording = null;
        if (i + 1 !== length) return next();
        if (
          previous &&
          (!previous.result || !validateQuickCheck(previous.result, context, takes, Date.now()))
        )
          return replace();
        stream.alignmentEnded();
        running = false;
        callbacks.current.finish(previous ?? checkFixations(takes, context, mode, created));
      };
      const tick = () => {
        if (!running || stream.signal.aborted) return;
        try {
          if (document.hidden) return fail('interrupted');
          if (!sameCalibrationContext(contextFor(stream, board, context), context))
            return fail('geometry');
          if (!stream.clockOK()) return;
          if (previous?.result && !withinSession(previous.result.createdAtMs, Date.now()))
            return fail('alignment');
          if (!withinSession(created, Date.now())) return fail('alignment');
          const now = performance.now();
          const cue = stream.tracking(now);
          if (cue.hint === 'MULTIPLE') return fail('multiple');
          if (cue.hint === 'ORDER') return fail('identity');
          const face = cue.eyes.find((e) => e.face)?.face;
          const displaced = !!(anchor && face && !sameFraming(face, anchor));
          if (i < 0) {
            if (now - shown >= 1300) next();
          } else if (recording === null) {
            if (!cue.stable || !face || displaced) {
              if (now - shown >= settleMs) change(displaced ? 'reposition' : 'wait');
            } else {
              if (state === 'wait' || state === 'reposition') {
                shown = now;
                change('settle');
              }
              if (now - shown >= settleMs) {
                anchor ??= { ...face };
                recording = now;
                stream.begin(now);
                change('record');
              }
            }
          } else {
            // A blink on a fresh frame need not invalidate an otherwise
            // complete fixation. A real outage or a displaced face does.
            if (displaced || stream.gapSinceReady(now) > 350) interrupted = true;
            if (now - recording >= holdMs) {
              // A late paint on a stationary target invalidates this hold.
              // A divergent clock or disconnected source is terminal (checked above and in finishDot).
              if (now - recording - holdMs > TEST_POLICY.maxPresentationGapMs) interrupted = true;
              void complete(recording, now).then(
                () => {
                  if (running) handle = requestAnimationFrame(tick);
                },
                () => fail('clock'),
              );
              return;
            }
          }
          handle = requestAnimationFrame(tick);
        } catch {
          fail('geometry');
        }
      };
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
  }, [length, mode, stream, full, previous]);
  const waiting = phase === 'wait' || phase === 'reposition';
  return (
    <main className="stage" tabIndex={-1} aria-label={tx('Eye alignment', 'Căn mắt')}>
      {stageHeader}
      <div className="stage-board" data-testid="alignment" ref={ref} data-phase={phase}>
        <div ref={dot} className="dot" aria-hidden="true" />
        {index < 0 && (
          <div className="step-message">
            <strong>
              {previous
                ? tx('Quick check', 'Kiểm tra nhanh')
                : tx('Look at each dot', 'Nhìn từng chấm')}
            </strong>
          </div>
        )}
        {waiting && (
          <div
            className="dot-wait"
            style={
              CALIBRATION_TARGETS[previous ? CHECK_INDICES[index] : index]?.y >= 0.5
                ? { top: '4%' }
                : { bottom: '4%' }
            }
            role="status"
            data-testid="eye-recovery"
          >
            {phase === 'reposition'
              ? tx('Return to your starting position', 'Trở về vị trí ban đầu')
              : tx(
                  'Keep looking here. We’ll resume automatically.',
                  'Nhìn chấm này. Ứng dụng sẽ tự tiếp tục.',
                )}
          </div>
        )}
      </div>
      <progress
        max={length}
        value={Math.max(0, index)}
        aria-label={tx('Completed positions', 'Số chấm đã xong')}
      />
      <footer>
        <output aria-live="off">
          <span className="timer">
            {index + 1}/{length}
          </span>
        </output>
        <button onClick={cancel} data-testid="cancel">
          <X />
          {tx('Stop alignment', 'Dừng căn mắt')}
        </button>
      </footer>
    </main>
  );
}
