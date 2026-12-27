import type { SensorStamp } from './frameAudit';
import type { CapturePath } from './frameRate';

// The receiver may synchronously transfer a VideoFrame to another context.
// Otherwise it must clone it before returning. The timestamp of a video
// presentation cannot be used to certify camera acquisition.
export type BrowserFrame = {
  // Browser-only tracks lack independent exposure evidence.
  sensor?: SensorStamp;
  image: VideoFrame | HTMLVideoElement;
  timestampUs: number;
  receivedMs: number;
  width: number;
  height: number;
};
export type Subscription = { path: CapturePath; stop: () => void };
export type Subscribe = (
  receive: (frame: BrowserFrame) => void,
  failure: () => void,
) => Subscription;
export type TrackProcessorConstructor = new (options: {
  track: MediaStreamTrack;
  maxBufferSize?: number;
}) => { readable: ReadableStream<VideoFrame> };

export function frameSource(
  track: MediaStreamTrack,
  video: HTMLVideoElement,
  signal: AbortSignal,
): Subscribe {
  return (receive, failure) => {
    if (signal.aborted) throw new DOMException('interrupted', 'AbortError');
    const Processor = (
      globalThis as typeof globalThis & { MediaStreamTrackProcessor?: TrackProcessorConstructor }
    ).MediaStreamTrackProcessor;
    let running = true;
    let cancel = () => {};
    const stop = () => {
      if (!running) return;
      running = false;
      signal.removeEventListener('abort', interrupted);
      cancel();
    };
    function interrupted() {
      if (!running) return;
      stop();
      failure();
    }
    let reader: ReadableStreamDefaultReader<VideoFrame> | undefined;
    if (Processor) {
      try {
        reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
      } catch {
        /* A few browsers expose only a partial processor implementation. */
      }
    }
    if (reader) {
      const stream = reader;
      cancel = () => {
        void stream.cancel().catch(() => undefined);
      };
      signal.addEventListener('abort', interrupted, { once: true });
      void (async () => {
        try {
          while (running) {
            const { value, done } = await stream.read();
            if (done) break;
            try {
              if (running)
                receive({
                  image: value,
                  timestampUs: value.timestamp,
                  receivedMs: performance.now(),
                  width: value.displayWidth,
                  height: value.displayHeight,
                });
            } finally {
              value.close();
            }
          }
        } catch {
          /* An unreadable camera is a failed subscription. */
        } finally {
          interrupted();
          stream.releaseLock();
        }
      })();
      return { path: 'track-processor', stop };
    }
    let path: CapturePath = 'video-presentation';
    const subscription: Subscription = {
      get path() {
        return path;
      },
      stop,
    };
    const display = () => {
      if (!running) return;
      if (typeof video.requestVideoFrameCallback !== 'function') {
        interrupted();
        return;
      }
      let handle = 0;
      let captureClock: boolean | undefined;
      let lastCount = 0;
      const next: VideoFrameRequestCallback = (_, frame) => {
        if (!running) return;
        try {
          // Some video elements present advancing captures with mediaTime=0
          // throughout. Lock one source clock. Never substitute a JS timer.
          captureClock ??= Number.isFinite(frame.captureTime);
          const pts = captureClock ? Number(frame.captureTime) * 1000 : frame.mediaTime * 1e6;
          if (frame.presentedFrames > lastCount && Number.isFinite(pts)) {
            lastCount = frame.presentedFrames;
            receive({
              image: video,
              timestampUs: Math.round(pts),
              receivedMs: performance.now(),
              width: video.videoWidth,
              height: video.videoHeight,
            });
          }
          if (running) handle = video.requestVideoFrameCallback(next);
        } catch {
          interrupted();
        }
      };
      cancel = () => video.cancelVideoFrameCallback(handle);
      handle = video.requestVideoFrameCallback(next);
    };
    signal.addEventListener('abort', interrupted, { once: true });
    let worker: Worker | undefined, clone: MediaStreamTrack | undefined;
    let initial: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    const dispose = () => {
      if (finished) return;
      finished = true;
      clearTimeout(initial);
      clone?.stop();
      if (!worker) return;
      const active = worker;
      const force = setTimeout(() => active.terminate(), 250);
      active.onmessage = (e) => {
        if (e.data === 'closed') {
          clearTimeout(force);
          active.terminate();
        } else e.data.close();
      };
      active.postMessage('stop');
    };
    const fallback = () => {
      if (finished || !running) return;
      if (path === 'track-processor') interrupted();
      else {
        dispose();
        display();
      }
    };
    try {
      worker = new Worker('/vision/track.js');
      clone = track.clone();
      cancel = dispose;
      worker.onerror = fallback;
      worker.onmessageerror = fallback;
      worker.onmessage = (e: MessageEvent<VideoFrame | 'closed'>) => {
        const value = e.data;
        if (value === 'closed') {
          fallback();
          return;
        }
        try {
          if (!running || finished) return;
          clearTimeout(initial);
          path = 'track-processor';
          receive({
            image: value,
            timestampUs: value.timestamp,
            receivedMs: performance.now(),
            width: value.displayWidth,
            height: value.displayHeight,
          });
        } catch {
          interrupted();
        } finally {
          value.close();
        }
      };
      worker.postMessage(clone, [clone]);
      initial = setTimeout(fallback, 1800);
    } catch {
      fallback();
    }
    return subscription;
  };
}
