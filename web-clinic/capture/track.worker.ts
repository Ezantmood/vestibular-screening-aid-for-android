import type { TrackProcessorConstructor } from '../../src/camera/browserFrames';

// Some engines expose MediaStreamTrackProcessor only in a dedicated worker.
// A clone lets the preview and optional recorder continue using the source.
// Probe before publishing a single frame so a fallback never splices clocks.
let track: MediaStreamTrack | undefined;
let reader: ReadableStreamDefaultReader<VideoFrame> | undefined;
let closed = false;
function stop() {
  if (closed) return;
  closed = true;
  track?.stop();
  void reader?.cancel().catch(() => undefined);
  self.postMessage('closed');
}
async function start(input: MediaStreamTrack) {
  track = input;
  try {
    const Processor = (
      globalThis as typeof globalThis & { MediaStreamTrackProcessor?: TrackProcessorConstructor }
    ).MediaStreamTrackProcessor;
    if (!Processor) throw Error('No processor');
    reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
    let first: number | undefined,
      seen = 0,
      started = false;
    while (!closed) {
      const { value, done } = await reader.read();
      if (done) break;
      try {
        const time = value.timestamp;
        first ??= time;
        if (!started) {
          seen++;
          if (Number.isFinite(time) && time > first) started = true;
          else if (seen >= 5) throw Error('No media timestamps');
          else continue;
        }
        if (!closed)
          (
            self as unknown as { postMessage: (frame: VideoFrame, transfer: VideoFrame[]) => void }
          ).postMessage(value, [value]);
      } finally {
        value.close();
      }
    }
  } catch {
    /* The consumer can still use presentation metadata before acquisition begins. */
  } finally {
    stop();
  }
}
self.onmessage = (e: MessageEvent<MediaStreamTrack | 'stop'>) => {
  if (e.data === 'stop') stop();
  else void start(e.data);
};
