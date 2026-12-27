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
  self.onmessage = (event: MessageEvent<Frame | { port: MessagePort }>) => {
    try {
      if ('port' in event.data) {
        // One detector, in capture order. Only the other worker can see
        // intermediate landmarks. Keep original x/y precision and face count.
        if (direct) throw Error('Cannot switch paths during capture');
        const { port } = event.data;
        port.onmessageerror = fail;
        port.onmessage = ({ data }: MessageEvent<ModelInput>) => {
          try {
            const { pixels, width, height, frameIndex, decodedPtsUs } = data;
            const input = new ImageData(pixels, width, height);
            const result = detector.detectForVideo(input, decodedPtsUs / 1000);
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
            const output: ModelOutput = { frameIndex, decodedPtsUs, faces };
            port.postMessage(
              output,
              faces.map((face) => face.buffer),
            );
          } catch {
            fail();
          }
        };
        port.postMessage({ indices });
        return;
      }
      direct ??= frameSurface();
      const input = direct.draw(event.data);
      const result = detector.detectForVideo(input, event.data.decodedPtsUs / 1000);
      self.postMessage(inspect(direct, event.data, result.faceLandmarks));
    } catch {
      fail();
    }
  };
  self.postMessage({ kind: 'ready' });
}
void initialise().catch(() => self.postMessage({ kind: 'error', where: 'model' }));
