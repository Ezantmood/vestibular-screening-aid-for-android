import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { eyelidIndices } from '../../src/camera/landmarkFrame';
import {
  frameInspector,
  frameSurface,
  type Frame,
  type ModelInput,
  type ModelOutput,
} from './framePixels';

// Classic, same-origin worker. Never share model state between visits.
async function initialise() {
  const indices = {
    left: eyelidIndices(FaceLandmarker.FACE_LANDMARKS_LEFT_EYE),
    right: eyelidIndices(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE),
  };
  const base = new URL('/vision/', self.location.href).href;
  // The bundled runtime tries to post diagnostics during long sessions.
  // Restrict fetch in this dedicated worker before model initialisation.
  // The page and its account requests run in a separate global context.
  const assets = new Set([
    base + 'vision_wasm_internal.js',
    base + 'vision_wasm_internal.wasm',
    base + 'face_landmarker.task',
  ]);
  const read = self.fetch.bind(self);
  self.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.method !== 'GET' || !assets.has(request.url))
      throw new TypeError('Only packaged vision assets can be loaded');
    return read(request, { mode: 'same-origin', redirect: 'error' });
  };
  const files = await FilesetResolver.forVisionTasks(base.slice(0, -1));
  const detector = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 2,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: false,
  });
  assets.clear();
  let direct: ReturnType<typeof frameSurface> | undefined;
  const inspect = frameInspector(indices);
  const fail = () => self.postMessage({ kind: 'error', where: 'frame' });
  self.onmessage = (event: MessageEvent<Frame | { port: MessagePort } | { ping: number }>) => {
    try {
      if ('ping' in event.data) {
        self.postMessage({ kind: 'pong', ping: event.data.ping });
        return;
      }
      if ('port' in event.data) {
        // One detector, in capture order. Only the other worker can see
        // intermediate landmarks. Keep original x/y precision and face count.
        if (direct) throw Error('Cannot switch paths during capture');
        const { port } = event.data;
        port.onmessageerror = fail;
        port.onmessage = ({ data }: MessageEvent<ModelInput | { ping: number }>) => {
          if ('ping' in data) {
            self.postMessage({ kind: 'pong', ping: data.ping });
            return;
          }
          try {
            const { frameIndex, decodedPtsUs } = data;
            const input =
              'bitmap' in data ? data.bitmap : new ImageData(data.pixels, data.width, data.height);
            const start = performance.now();
            const result = detector.detectForVideo(input, decodedPtsUs / 1000);
            const inferenceMs = performance.now() - start;
            // A scheduling notice only. Samples come from the pixel worker
            // after matching this stamp and reading both eyes.
            self.postMessage({ kind: 'inferred', frameIndex, decodedPtsUs });
            const faces = result.faceLandmarks.map((points) => {
              const xy = new Float64Array(2 * points.length);
              for (let i = 0; i < points.length; i++) {
                xy[2 * i] = points[i].x;
                xy[2 * i + 1] = points[i].y;
              }
              return xy;
            });
            const output: ModelOutput = { frameIndex, decodedPtsUs, faces, inferenceMs };
            port.postMessage(
              output,
              faces.map((face) => face.buffer),
            );
          } catch {
            fail();
          } finally {
            if ('bitmap' in data) data.bitmap.close();
          }
        };
        port.postMessage({ indices });
        return;
      }
      direct ??= frameSurface();
      const start = performance.now();
      const input = direct.draw(event.data);
      const drawn = performance.now();
      const result = detector.detectForVideo(input, event.data.decodedPtsUs / 1000);
      const inferred = performance.now();
      const response = inspect(direct, event.data, result.faceLandmarks);
      self.postMessage({
        ...response,
        cost: {
          drawMs: drawn - start,
          workerMs: performance.now() - start,
          detectorRoundTripMs: inferred - drawn,
          inferenceMs: inferred - drawn,
          inspectMs: performance.now() - inferred,
        },
      });
    } catch {
      fail();
    }
  };
  self.postMessage({ kind: 'ready' });
}
void initialise().catch(() => self.postMessage({ kind: 'error', where: 'model' }));
