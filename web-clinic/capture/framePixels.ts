import {
  inspectFrame,
  luminance,
  type EyeIndices,
  type Stamp,
} from '../../src/camera/landmarkFrame';
import type { EyeContour } from '../../src/eyetracking/pupil/eyeGeometry';

export type Frame = Stamp & { image: VideoFrame | ImageBitmap; width: number; height: number };
export type ModelInput = Stamp &
  (
    | { bitmap: ImageBitmap }
    | {
        pixels: Uint8ClampedArray<ArrayBuffer>;
        width: number;
        height: number;
      }
  );
export type StageTime = {
  drawMs: number;
  inferenceMs: number;
  inspectMs: number;
  workerMs: number;
  detectorRoundTripMs: number;
};
export type ModelOutput = Stamp & { faces: Float64Array[]; inferenceMs: number };

// One surface per outstanding image. A prepared image never overwrites the
// native pixels used to read pupils for the current detector result.
export function frameSurface(transfer = false) {
  const canvas = new OffscreenCanvas(1, 1),
    thumb = new OffscreenCanvas(96, 54),
    reduced = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const small = thumb.getContext('2d', { willReadFrequently: true });
  // Keep the original raster path for direct inference and older engines.
  const scale = reduced.getContext('2d', { willReadFrequently: true });
  if (!ctx || !small) throw Error('Canvas unavailable');
  return {
    canvas,
    thumb,
    ctx,
    thumbnail() {
      small.drawImage(canvas, 0, 0, thumb.width, thumb.height);
      return small.getImageData(0, 0, thumb.width, thumb.height).data;
    },
    draw({ image, width, height }: Frame) {
      try {
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        ctx.drawImage(image, 0, 0, width, height);
        const factor = 512 / Math.max(width, height);
        if (!scale || factor >= 0.8) return canvas;
        const w = Math.round(width * factor),
          h = Math.round(height * factor);
        if (w !== reduced.width || h !== reduced.height) {
          reduced.width = w;
          reduced.height = h;
        }
        scale.drawImage(canvas, 0, 0, w, h);
        // Transfer only the 512px detector surface. It is completely redrawn
        // before reuse. Native-resolution pupil pixels stay on this worker.
        if (transfer && typeof reduced.transferToImageBitmap === 'function')
          return reduced.transferToImageBitmap();
        return scale.getImageData(0, 0, w, h);
      } finally {
        image.close();
      }
    },
  };
}

// Only committed analyses advance the repeated-image check. Preparing or
// replacing a queued frame must never produce a sample or change this state.
export function frameInspector(indices: EyeIndices) {
  let previous: Uint8Array | undefined;
  let lastWidth = 0,
    lastHeight = 0;
  return (
    surface: ReturnType<typeof frameSurface>,
    stamp: Stamp,
    faces: readonly EyeContour[],
    raw = surface.thumbnail(),
  ) => {
    const { canvas, thumb, ctx } = surface;
    const { width, height } = canvas;
    previous ??= new Uint8Array(thumb.width * thumb.height);
    let total = 0;
    let same = width === lastWidth && height === lastHeight;
    for (let i = 0; i < previous.length; i++) {
      const y = luminance(raw, i * 4);
      if (y !== previous[i]) same = false;
      previous[i] = y;
      total += y;
    }
    lastWidth = width;
    lastHeight = height;
    const { frameIndex, decodedPtsUs } = stamp;
    const frame = inspectFrame(
      faces,
      indices,
      { frameIndex, decodedPtsUs },
      width,
      height,
      total / previous.length,
      (x, y, w, h) => ctx.getImageData(x, y, w, h).data,
    );
    return { kind: 'frame' as const, frameIndex, decodedPtsUs, frame, same };
  };
}
