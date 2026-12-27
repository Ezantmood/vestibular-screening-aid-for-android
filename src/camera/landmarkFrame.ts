import { classifyFramingState, type FramingState } from '../eyetracking/framing';
import type { EyeObservation } from '../eyetracking/calibration/types';
import { CALIBRATION_POLICY, gazeFeature } from '../eyetracking/calibration/calibration';
import { percentileDarkDetector } from '../eyetracking/pupil/detectors';
import {
  eyeCoordinateFrame,
  type EyePoint,
  type EyeContour,
} from '../eyetracking/pupil/eyeGeometry';
import type { EyeSide } from '../eyetracking/pupil/pupilTypes';

export type EyeMode = EyeSide | 'both';
export type LiveHint =
  FramingState | 'DARK' | 'MOVING' | 'MULTIPLE' | 'ORDER' | 'STALE' | 'ONE_EYE';
type Box = EyeObservation['roi'];
type PixelReader = (x: number, y: number, w: number, h: number) => ArrayLike<number>;
export type FrameResult = {
  hint: LiveHint;
  eyes: EyeObservation[];
  // No image or face mesh is sent back to the app.
  centre: EyePoint | null;
};
export type Stamp = { frameIndex: number; decodedPtsUs: number };
export type EyeIndices = Record<EyeSide, readonly number[]>;
const sides = ['left', 'right'] as const;

// MediaPipe supplies two eight-edge chains from the same start to the same end.
// Close the polygon by following the second chain in reverse.
export function eyelidIndices(path: readonly { start: number; end: number }[]) {
  if (
    path.length !== 16 ||
    path[0].start !== path[8].start ||
    path[7].end !== path[15].end ||
    path.some((edge, i) => i % 8 !== 0 && path[i - 1].end !== edge.start)
  )
    throw Error('Unexpected eyelid layout');
  const ids = [
    ...path.slice(0, 8).map((p) => p.start),
    ...path
      .slice(8)
      .reverse()
      .map((p) => p.end),
  ];
  if (new Set(ids).size !== 16) throw Error('Invalid eyelid polygon');
  return ids;
}

// Half-pixel scanlines use the same even-odd rule as a ray cast per pixel.
// A single row has at most 16 crossings. Keep this off the rendering thread.
export function apertureMask(
  polygon: EyeContour,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const mask = new Uint8Array(width * height);
  const crossings: number[] = [];
  for (let row = 0; row < height; row++) {
    const py = y + row + 0.5;
    crossings.length = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i],
        b = polygon[j];
      if (a.y > py !== b.y > py) crossings.push(a.x + ((b.x - a.x) * (py - a.y)) / (b.y - a.y));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const start = Math.max(0, Math.ceil(crossings[i] - x - 0.5));
      const end = Math.min(width, Math.ceil(crossings[i + 1] - x - 0.5));
      if (end > start) mask.fill(1, row * width + start, row * width + end);
    }
  }
  return mask;
}
export function luminance(rgba: ArrayLike<number>, i: number) {
  return Math.round((77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) / 256);
}
export function missingEye(eyeSide: EyeSide, stamp: Stamp): EyeObservation {
  return {
    frameIndex: stamp.frameIndex,
    decodedPtsUs: stamp.decodedPtsUs,
    eyeSide,
    x: null,
    y: null,
    confidence: 0,
    roi: { x: 0, y: 0, width: 0, height: 0 },
    face: null,
    faceRotation: 0,
    estimated: false,
  };
}

function bounds(points: EyeContour): Box {
  const x = points.map((p) => p.x),
    y = points.map((p) => p.y);
  const minX = Math.min(...x),
    minY = Math.min(...y);
  return { x: minX, y: minY, width: Math.max(...x) - minX, height: Math.max(...y) - minY };
}

export function readPupil(
  contour: EyeContour,
  face: Box,
  side: EyeSide,
  stamp: Stamp,
  read: PixelReader,
  frameWidth: number,
  frameHeight: number,
): EyeObservation {
  const empty = missingEye(side, stamp);
  const frame = eyeCoordinateFrame(contour);
  if (!frame) return empty;
  const box = bounds(contour),
    margin = 0.06 * frame.width;
  const x = Math.floor(box.x - margin),
    y = Math.floor(box.y - margin);
  const width = Math.ceil(box.x + box.width + margin) - x,
    height = Math.ceil(box.y + box.height + margin) - y;
  if (
    x < 0 ||
    y < 0 ||
    x + width > frameWidth ||
    y + height > frameHeight ||
    width > face.width ||
    height > face.height
  )
    return empty;
  const pixels = read(x, y, width, height);
  if (pixels.length !== width * height * 4) return empty;
  const data = new Uint8Array(width * height);
  const mask = apertureMask(contour, x, y, width, height);
  let total = 0,
    n = 0;
  for (let i = 0; i < data.length; i++) {
    if (mask[i]) {
      data[i] = luminance(pixels, 4 * i);
      total += data[i];
      n++;
    } else data[i] = 255;
  }
  // Keep eyelashes and background out of the detector, but do not let the
  // bright mask supply false contrast to an otherwise flat dark aperture.
  if (n < 24 || total / n < 28) return empty;
  const result = percentileDarkDetector.detect({ data, width, height });
  const cx = result.centroidXInRoi,
    cy = result.centroidYInRoi;
  if (
    !result.success ||
    cx === null ||
    cy === null ||
    result.confidence < CALIBRATION_POLICY.minConfidence
  )
    return empty;
  const pixel = Math.round(cy) * width + Math.round(cx);
  if (!mask[pixel] || total / n - data[pixel] < 12) return empty;
  const sample: EyeObservation = {
    ...stamp,
    eyeSide: side,
    x: (cx + 0.5) / width,
    y: (cy + 0.5) / height,
    confidence: result.confidence,
    eyeContour: contour,
    face,
    roi: { x, y, width, height },
    faceRotation: 0,
    estimated: false,
  };
  return gazeFeature(sample) ? sample : empty;
}

export function inspectFrame(
  faces: readonly EyeContour[],
  indices: EyeIndices,
  stamp: Stamp,
  width: number,
  height: number,
  meanY: number,
  read: PixelReader,
): FrameResult {
  const fail = (hint: LiveHint): FrameResult => ({
    hint,
    eyes: sides.map((side) => missingEye(side, stamp)),
    centre: null,
  });
  if (faces.length > 1) return fail('MULTIPLE');
  if (meanY < 38) return fail('DARK');
  const landmarks = faces[0];
  if (!landmarks?.length || !landmarks.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
    return fail('NO_FACE');
  const norm = bounds(landmarks);
  const hint = classifyFramingState(
    {
      faceFound: true,
      faceLeft: norm.x,
      faceRight: norm.x + norm.width,
      faceTop: norm.y,
      faceBottom: norm.y + norm.height,
      leftEyeLandmark: false,
      rightEyeLandmark: false,
      leftEyeOpenProb: null,
      rightEyeOpenProb: null,
    },
    undefined,
    false,
  );
  if (hint !== 'READY') return fail(hint);
  const centre = { x: norm.x + norm.width / 2, y: norm.y + norm.height / 2 };
  const face = {
    x: norm.x * width,
    y: norm.y * height,
    width: norm.width * width,
    height: norm.height * height,
  };
  const contours = sides.map((side) =>
    indices[side]
      .map((i) => landmarks[i])
      .filter(Boolean)
      .map((p) => ({ x: p.x * width, y: p.y * height })),
  );
  if (contours.some((c) => c.length !== 16)) return fail('EYES_NOT_VISIBLE');
  // The raw frame is unflipped. Reject overlapping or inverted eye regions
  // rather than assigning identity based on the available pupil.
  const left = bounds(contours[0]),
    right = bounds(contours[1]);
  if (left.x <= right.x + right.width) return fail('ORDER');
  const eyes = sides.map((side, i) =>
    readPupil(contours[i], face, side, stamp, read, width, height),
  );
  const present = eyes.filter((eye) => eye.x !== null).length;
  return {
    hint: present === 2 ? 'READY' : present === 1 ? 'ONE_EYE' : 'EYES_NOT_VISIBLE',
    eyes,
    centre,
  };
}

export function selectEyes(frame: FrameResult, mode: EyeMode, inputMirrored: boolean) {
  const eyes = frame.eyes
    .map((s) => {
      const eyeSide: EyeSide = !inputMirrored ? s.eyeSide : s.eyeSide === 'left' ? 'right' : 'left';
      return { ...s, eyeSide };
    })
    .filter((s) => mode === 'both' || s.eyeSide === mode);
  // Keep selected observations in anatomical order after the explicit swap.
  if (inputMirrored && mode === 'both') eyes.reverse();
  const ready =
    eyes.length === (mode === 'both' ? 2 : 1) && eyes.every((e) => e.x !== null && e.y !== null);
  const hint: LiveHint = ready
    ? 'READY'
    : frame.hint === 'ONE_EYE' && mode !== 'both'
      ? 'EYES_NOT_VISIBLE'
      : frame.hint;
  return { ...frame, hint, eyes };
}

export function relativeFeature(eye: EyeObservation, inputMirrored: boolean) {
  if (eye.estimated || eye.confidence < CALIBRATION_POLICY.minConfidence) return null;
  const f = gazeFeature(eye);
  return f ? { x: inputMirrored ? f.x : 1 - f.x, y: f.y } : null;
}

export function marker(eye: EyeObservation, width: number, height: number, mirrored: boolean) {
  if (eye.x === null || eye.y === null) return null;
  const x = (eye.roi.x + eye.x * eye.roi.width) / width;
  return {
    x: mirrored ? 1 - x : x,
    y: (eye.roi.y + eye.y * eye.roi.height) / height,
    eyeSide: eye.eyeSide,
  };
}
