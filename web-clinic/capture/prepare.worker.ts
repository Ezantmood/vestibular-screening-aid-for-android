import type { EyeIndices, Stamp } from '../../src/camera/landmarkFrame';
import {
  frameInspector,
  frameSurface,
  type Frame,
  type ModelInput,
  type ModelOutput,
} from './framePixels';

// WebKit presentation frames can arrive while inference is still running.
// Only draw the waiting image. The main thread must still authorise inference
// using its original arrival time, queue limit and latency budget.
type Job = {
  surface: ReturnType<typeof frameSurface>;
  input: ModelInput;
  drawMs: number;
  started: number;
};
type Request = (Frame & { prepare?: boolean }) | { use: Stamp } | { ping: number };
function fail(where: 'identity' | 'frame') {
  self.postMessage({ kind: 'error', where });
  self.close();
}

function connect(port: MessagePort) {
  const first = frameSurface(true),
    second = frameSurface(true);
  let pending:
    (Job & { thumbnail: ImageData['data']; thumbnailMs: number; posted: number }) | undefined;
  let prepared: Job | undefined, admitted: Job | undefined;
  let inspect: ReturnType<typeof frameInspector> | undefined;

  function send(job: Job) {
    if (pending) throw Error('Detector busy');
    prepared = undefined;
    const posted = performance.now();
    const payload = 'bitmap' in job.input ? job.input.bitmap : job.input.pixels.buffer;
    try {
      port.postMessage(job.input, [payload]);
    } catch (error) {
      if ('bitmap' in job.input) job.input.bitmap.close();
      throw error;
    }
    // Overlap the synchronous thumbnail read with inference. Never read a
    // dropped image or advance the repeat check before its result arrives.
    const clock = performance.now();
    pending = {
      ...job,
      posted,
      thumbnail: job.surface.thumbnail(),
      thumbnailMs: performance.now() - clock,
    };
  }
  function matches(job: Job | undefined, stamp: Stamp): job is Job {
    return (
      !!job &&
      job.input.frameIndex === stamp.frameIndex &&
      job.input.decodedPtsUs === stamp.decodedPtsUs
    );
  }
  port.onmessageerror = () => fail('frame');
  port.onmessage = ({ data }: MessageEvent<ModelOutput | { indices: EyeIndices }>) => {
    try {
      if ('indices' in data) {
        if (inspect) throw Error('Unexpected detector change');
        inspect = frameInspector(data.indices);
        return;
      }
      if (!inspect || !matches(pending, data)) return fail('identity');
      const detectorRoundTripMs = performance.now() - pending.posted;
      const completed = pending;
      pending = undefined;
      // The page may have approved the waiting image before the private
      // channel delivered these landmarks. Start only after matching them.
      if (admitted) {
        send(admitted);
        admitted = undefined;
      }
      const clock = performance.now();
      const faces = data.faces.map((xy) =>
        Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] })),
      );
      const response = inspect(completed.surface, data, faces, completed.thumbnail);
      self.postMessage({
        ...response,
        cost: {
          drawMs: completed.drawMs,
          detectorRoundTripMs,
          workerMs: performance.now() - completed.started,
          inferenceMs: data.inferenceMs,
          inspectMs: performance.now() - clock + completed.thumbnailMs,
        },
      });
    } catch {
      fail('frame');
    }
  };
  self.onmessage = ({ data }: MessageEvent<Request>) => {
    try {
      if ('ping' in data) {
        port.postMessage(data);
        return;
      }
      if (admitted) {
        if ('image' in data) data.image.close();
        return fail('identity');
      }
      if ('use' in data) {
        if (!matches(prepared, data.use)) return fail('identity');
        if (pending) {
          admitted = prepared;
          prepared = undefined;
        } else send(prepared);
        return;
      }
      if (prepared && 'bitmap' in prepared.input) prepared.input.bitmap.close();
      prepared = undefined;
      const surface = pending?.surface === first ? second : first;
      const clock = performance.now();
      const image = surface.draw(data);
      const drawMs = performance.now() - clock;
      if (image instanceof OffscreenCanvas) throw Error('Unexpected detector input');
      const { frameIndex, decodedPtsUs } = data;
      const input: ModelInput =
        image instanceof ImageBitmap
          ? { frameIndex, decodedPtsUs, bitmap: image }
          : {
              frameIndex,
              decodedPtsUs,
              pixels: image.data,
              width: image.width,
              height: image.height,
            };
      const job = { surface, input, drawMs, started: clock };
      if (data.prepare) prepared = job;
      else send(job);
    } catch {
      fail('frame');
    }
  };
}
self.onmessage = ({ data }: MessageEvent<{ port: MessagePort }>) => connect(data.port);
