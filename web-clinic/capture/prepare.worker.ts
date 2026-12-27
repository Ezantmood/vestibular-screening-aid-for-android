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
type Job = { surface: ReturnType<typeof frameSurface>; input: ModelInput };
type Request = (Frame & { prepare?: boolean }) | { use: Stamp };
function fail(where: 'identity' | 'frame') {
  self.postMessage({ kind: 'error', where });
  self.close();
}

function connect(port: MessagePort) {
  const first = frameSurface(),
    second = frameSurface();
  let pending: (Job & { thumbnail: ImageData['data'] }) | undefined;
  let prepared: Job | undefined, admitted: Job | undefined;
  let inspect: ReturnType<typeof frameInspector> | undefined;

  function send(job: Job) {
    if (pending) throw Error('Detector busy');
    prepared = undefined;
    port.postMessage(job.input, [job.input.pixels.buffer]);
    // Overlap the synchronous thumbnail read with inference. Never read a
    // dropped image or advance the repeat check before its result arrives.
    pending = { ...job, thumbnail: job.surface.thumbnail() };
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
      const completed = pending;
      pending = undefined;
      // The page may have approved the waiting image before the private
      // channel delivered these landmarks. Start only after matching them.
      if (admitted) {
        send(admitted);
        admitted = undefined;
      }
      const faces = data.faces.map((xy) =>
        Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] })),
      );
      self.postMessage(inspect(completed.surface, data, faces, completed.thumbnail));
    } catch {
      fail('frame');
    }
  };
  self.onmessage = ({ data }: MessageEvent<Request>) => {
    try {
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
      const surface = pending?.surface === first ? second : first;
      const image = surface.draw(data);
      if (!(image instanceof ImageData)) throw Error('Unexpected detector input');
      const { frameIndex, decodedPtsUs } = data;
      const input = {
        frameIndex,
        decodedPtsUs,
        pixels: image.data,
        width: image.width,
        height: image.height,
      };
      const job = { surface, input };
      if (data.prepare) prepared = job;
      else send(job);
    } catch {
      fail('frame');
    }
  };
}
self.onmessage = ({ data }: MessageEvent<{ port: MessagePort }>) => connect(data.port);
