import { CaptureCancelled, EyeTrackingNotReady } from '../../camera/recordingPreparation';
import { assessDot, withinSession } from './session';
import type { CalibrationTake, CalibrationTarget } from './types';
import type { LiveAlignment } from './liveAlignment';

export type DotProgress = 'settle' | 'waiting' | 'checking' | 'retry';
type Options = {
  targets: readonly CalibrationTarget[];
  alignment: LiveAlignment;
  started: number;
  active: () => boolean;
  show: (point: CalibrationTarget, position: number) => Promise<number>;
  capture: (
    point: CalibrationTarget,
    presentedJsUs: number,
    countdown: boolean,
  ) => Promise<{
    read: () => Promise<CalibrationTake>;
    frames: number;
    discard: () => void;
  }>;
  progress: (phase: DotProgress, index: number) => void;
};
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Android capture and decoding can finish after a stop or route change.
// Each attempt owns one temporary file, one displayed dot and one time span.
export async function clinicalSequence(opts: Options) {
  const { alignment, targets, started } = opts;
  const chosen = alignment.selection;
  if (!chosen || (chosen !== 'both' && targets.length !== 9)) throw Error('Eye selection missing');
  const sides = chosen === 'both' ? (['left', 'right'] as const) : [chosen];
  const check = () => {
    if (alignment.unsafe) throw Error('Multiple faces');
    if (!opts.active()) throw new CaptureCancelled();
    if (!withinSession(started, Date.now()) || alignment.selection !== chosen)
      throw Error('Alignment expired');
  };
  const takes: CalibrationTake[] = [];
  let frames = 0,
    limited = 0,
    countdown = true,
    tries = 0;
  while (takes.length < targets.length) {
    check();
    const i = takes.length;
    const target = { ...targets[i] };
    const presented = await opts.show(target, i);
    check();
    opts.progress('settle', i);
    let stableSince = performance.now();
    let waiting = false;
    for (;;) {
      check();
      const now = performance.now();
      if (!alignment.ready(now)) {
        stableSince = now;
        if (now - presented / 1000 > 350) {
          waiting = true;
          opts.progress('waiting', i);
        }
      } else {
        if (waiting) {
          opts.progress('settle', i);
          waiting = false;
        }
        if (now - stableSince >= 750) break;
      }
      await pause(50);
    }
    try {
      const useCountdown = countdown;
      countdown = false;
      const clip = await opts.capture(target, presented, useCountdown);
      try {
        check();
        opts.progress('checking', i);
        const take = await clip.read();
        check();
        if (
          take.target.id !== target.id ||
          take.target.x !== target.x ||
          take.target.y !== target.y ||
          take.target.role !== target.role ||
          take.presentedJsUs !== presented ||
          (i > 0 && take.recordStartNativeUs <= takes[i - 1].recordEndNativeUs)
        )
          throw Error('Stale alignment take');
        const quality = assessDot(take, sides);
        if (quality === 'clock') throw Error('Inconsistent hold time');
        if (
          quality === 'retry' ||
          clip.frames <= 0 ||
          (quality === 'limited' && targets.length !== 9 && limited < 2 && tries++ === 0)
        ) {
          throw new EyeTrackingNotReady();
        }
        if (quality === 'limited') limited++;
        frames += clip.frames;
        takes.push(take);
        tries = 0;
      } finally {
        clip.discard();
      }
    } catch (error) {
      check();
      if (!(error instanceof EyeTrackingNotReady)) throw error;
      alignment.requireNew(performance.now());
      opts.progress('retry', i);
    }
  }
  check();
  return { takes, frames };
}
