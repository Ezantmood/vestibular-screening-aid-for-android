// Mathematical test input only. Imported exclusively by scripts/, never a camera source.
import { FrameRateMeter } from '../src/camera/frameRate';
import { RECORD_MS } from '../src/clinic/protocols';
import { simulateTrial, syntheticEye } from '../src/clinic/simulation';
import type { ClinicTestId } from '../src/clinic/types';
import { syntheticCalibrationTakes, SYNTHETIC_CONTEXT } from '../src/tests/validation/selfChecks';
import { analyseRecording, noteRuler } from '../web-clinic/capture/analyse';
import { checkFixations, mapperFor } from '../web-clinic/capture/calibration';
import type { Visit } from '../web-clinic/capture/liveStream';

export const start = 1000,
  stoppedAt = start + RECORD_MS;
export function rateOf(frames: Visit[], end = stoppedAt) {
  const meter = new FrameRateMeter();
  for (const f of frames) meter.add(f.decodedPtsUs, f.receivedMs);
  return meter.report('track-processor', 125, end);
}

export function fixture(
  id: ClinicTestId = 'smooth-pursuit',
  hz = 125,
): Parameters<typeof analyseRecording>[0] {
  const source = {};
  const takes = syntheticCalibrationTakes();
  const context = { ...SYNTHETIC_CONTEXT, viewportWidth: 360 };
  const check = checkFixations(takes, context, 'both');
  const frames = Array.from({ length: Math.floor((hz * RECORD_MS) / 1000) }, (_, i): Visit => {
    const us = Math.round((i * 1000000) / hz);
    const decodedPtsUs = 1000000 + us,
      tMs = us / 1000;
    return {
      frameIndex: i,
      decodedPtsUs,
      receivedMs: start + tMs + 1,
      sensor: {
        source,
        exposureUs: decodedPtsUs,
        localExposureMs: start + tMs,
        sequence: i,
        uncertaintyMs: 0.25,
      },
      latencyMs: 3,
      repeated: false,
      hint: 'READY',
      eyes: (['left', 'right'] as const).map((eyeSide) => {
        const { x, y } = syntheticEye(id, tMs, eyeSide === 'left');
        return {
          ...takes[0].samples[0],
          eyeSide,
          frameIndex: i,
          decodedPtsUs,
          x: 0.3 + x * 0.25,
          y: 0.3 + y * 0.25,
          confidence: 0.9,
        };
      }),
    };
  });
  return {
    testId: id,
    tape: { frames, evidence: rateOf(frames) },
    check,
    mapper: mapperFor(check, context, true),
    selection: { mode: 'both', inputMirrored: false },
    display: simulateTrial(id, 'complete').display,
    start,
    stoppedAt,
    group: 'adult',
    ownerUid: 'synthetic',
    patientId: null,
    facing: 'user',
  };
}
export function syntheticRecord(id: ClinicTestId) {
  const result = analyseRecording(fixture(id));
  if (!result) throw Error('Synthetic input unexpectedly rejected for ' + id);
  return id === 'npc' ? noteRuler(result, '4,7') : result;
}
