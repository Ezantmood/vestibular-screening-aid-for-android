import { defaultStimulus, targetAt } from '../tests/stimulus/engine';
import { positionAt, GAZE_POSITIONS } from './protocols';
import type { ClinicTestId } from './types';

// An abbreviated illustration, never a trial. Read the actual protocol for
// direction and order; use no acquisition, timing evaluation or scoring.
export function guideFrames(test: ClinicTestId) {
  if (test === 'npc') return [0, 1, 0].map((near) => ({ x: 0.5, y: 0.5, near, stripe: null }));
  if (test === 'smooth-pursuit' || test === 'horizontal-saccades') {
    const config = defaultStimulus(test);
    const times =
      test === 'smooth-pursuit'
        ? [0, 0.25, 0.5, 0.75, 1].map((part) => part * config.pursuitPeriodUs)
        : [0, config.saccadeHoldUs, 2 * config.saccadeHoldUs];
    return times.map((time) => ({ ...targetAt(config, time)!, near: 0, stripe: null }));
  }
  const times =
    test === 'okn'
      ? [0, 5000]
      : test === 'gaze-nystagmus'
        ? GAZE_POSITIONS.map((_, index) => index * 2000)
        : [0, 1000, 2000];
  return times.map((time) => ({ ...positionAt(test, time), near: 0 }));
}
