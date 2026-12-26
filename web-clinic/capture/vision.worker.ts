import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { eyelidIndices, inspectFrame, luminance, type Stamp } from '../../src/camera/landmarkFrame';

// Classic, same-origin worker. A single in-flight image bounds memory and
// does not delay target animation. All pixel buffers die with this worker.
type Frame = Stamp & { image: VideoFrame | ImageBitmap; width: number; height: number };
async function initialise() {
  const indices = {
    left: eyelidIndices(FaceLandmarker.FACE_LANDMARKS_LEFT_EYE),
    right: eyelidIndices(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE),
  };
  const base = new URL('/vision/', self.location.href).href;
  const files = await FilesetResolver.forVisionTasks(base.slice(0, -1));
  const detector = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 2,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false,
  });
  const canvas = new OffscreenCanvas(1, 1),
    thumb = new OffscreenCanvas(96, 54);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const small = thumb.getContext('2d', { willReadFrequently: true });
  if (!ctx || !small) throw Error('Canvas unavailable');
  // Scale only the detector input. Read every pupil on the original frame.
  const reduced = new OffscreenCanvas(1, 1);
  const scale = reduced.getContext('2d');
  let previous: Uint8Array | null = null;
  self.onmessage = (event: MessageEvent<Frame>) => {
    const { image, width, height, frameIndex, decodedPtsUs } = event.data;
    try {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        previous = null;
      }
      ctx.drawImage(image, 0, 0, width, height);
      small.drawImage(canvas, 0, 0, thumb.width, thumb.height);
      const raw = small.getImageData(0, 0, thumb.width, thumb.height).data;
      let total = 0;
      let same = previous !== null;
      const current = new Uint8Array(raw.length / 4);
      for (let i = 0; i < current.length; i++) {
        const y = luminance(raw, i * 4);
        current[i] = y;
        total += y;
        if (y !== previous?.[i]) same = false;
      }
      previous = current;
      const mean = total / current.length;
      let input = canvas;
      const factor = 512 / Math.max(width, height);
      if (scale && factor < 0.8) {
        const w = Math.round(width * factor),
          h = Math.round(height * factor);
        if (w !== reduced.width || h !== reduced.height) {
          reduced.width = w;
          reduced.height = h;
        }
        scale.drawImage(canvas, 0, 0, w, h);
        input = reduced;
      }
      const result = detector.detectForVideo(input, decodedPtsUs / 1000);
      const frame = inspectFrame(
        result.faceLandmarks,
        indices,
        { frameIndex, decodedPtsUs },
        width,
        height,
        mean,
        (x, y, w, h) => ctx.getImageData(x, y, w, h).data,
      );
      self.postMessage({ kind: 'frame', frameIndex, frame, same });
    } catch {
      self.postMessage({ kind: 'error', where: 'frame' });
    } finally {
      image.close();
    }
  };
  self.postMessage({ kind: 'ready' });
}
void initialise().catch(() => self.postMessage({ kind: 'error', where: 'model' }));
