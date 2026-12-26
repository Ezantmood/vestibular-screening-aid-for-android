import type { BrowserCameraService, CameraFeed } from './CameraService';
import { FrameRateMeter, WEB_CAMERA_TARGET_FPS, type CameraEvidence } from './frameRate';

type TrackProcessorConstructor = new (options: {
  track: MediaStreamTrack;
  maxBufferSize?: number;
}) => {
  readable: ReadableStream<VideoFrame>;
};

function interrupt(message = 'interrupted') {
  return new DOMException(message, 'AbortError');
}

function cancelable<T>(
  pending: Promise<T>,
  signal: AbortSignal,
  late?: (item: T) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason ?? interrupt());
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    pending
      .then((value) => {
        if (signal.aborted) late?.(value);
        else resolve(value);
      }, reject)
      .finally(() => signal.removeEventListener('abort', cancel));
  });
}

function stop(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

async function measureFrames(
  track: MediaStreamTrack,
  video: HTMLVideoElement,
  stopSignal: AbortSignal,
  durationMs: number,
): Promise<CameraEvidence> {
  const meter = new FrameRateMeter();
  const configured = track.getSettings().frameRate ?? null;
  const Processor = (
    globalThis as typeof globalThis & { MediaStreamTrackProcessor?: TrackProcessorConstructor }
  ).MediaStreamTrackProcessor;
  const clock = new AbortController();
  const end = () => clock.abort(interrupt());
  if (stopSignal.aborted) throw interrupt();
  stopSignal.addEventListener('abort', end, { once: true });
  const timer = setTimeout(end, durationMs + 3500);
  let first: number | null = null;
  const finished = (pts: number) => {
    const now = performance.now();
    first ??= now;
    meter.add(pts, now);
    return now - first >= durationMs;
  };
  try {
    if (Processor) {
      const reader = new Processor({ track, maxBufferSize: 1 }).readable.getReader();
      const cancel = () => {
        void reader.cancel().catch(() => undefined);
      };
      clock.signal.addEventListener('abort', cancel, { once: true });
      try {
        while (!clock.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) throw interrupt('track-ended');
          try {
            if (finished(value.timestamp)) return meter.report('track-processor', configured);
          } finally {
            value.close();
          }
        }
        throw interrupt();
      } finally {
        clock.signal.removeEventListener('abort', cancel);
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    }
    if (typeof video.requestVideoFrameCallback !== 'function')
      throw new DOMException('frame-timestamps', 'NotSupportedError');
    return await new Promise<CameraEvidence>((resolve, reject) => {
      let handle = 0;
      const cancel = () => {
        video.cancelVideoFrameCallback(handle);
        reject(interrupt());
      };
      clock.signal.addEventListener('abort', cancel, { once: true });
      const receive: VideoFrameRequestCallback = (_, frame) => {
        if (clock.signal.aborted) return;
        if (finished(Math.round(frame.mediaTime * 1e6))) {
          clock.signal.removeEventListener('abort', cancel);
          resolve(meter.report('video-presentation', configured));
        } else handle = video.requestVideoFrameCallback(receive);
      };
      handle = video.requestVideoFrameCallback(receive);
    });
  } finally {
    clearTimeout(timer);
    stopSignal.removeEventListener('abort', end);
  }
}

export const browserCamera: BrowserCameraService = {
  async open(video, signal, facing = 'user'): Promise<CameraFeed> {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext)
      throw new DOMException('secure-camera-unavailable', 'NotSupportedError');
    if (signal.aborted || document.hidden) throw interrupt();
    const life = new AbortController();
    const options = { signal: life.signal };
    let stream: MediaStream | undefined;
    const close = () => {
      if (life.signal.aborted) return;
      life.abort(interrupt());
      if (stream) stop(stream);
      if (video.srcObject === stream) {
        video.pause();
        video.srcObject = null;
      }
    };
    const hidden = () => {
      if (document.hidden) close();
    };
    const timer = setTimeout(close, 30000);
    signal.addEventListener('abort', close, { ...options, once: true });
    document.addEventListener('visibilitychange', hidden, options);
    window.addEventListener('pagehide', close, options);
    window.addEventListener('orientationchange', close, options);
    window.screen.orientation?.addEventListener('change', close, options);
    try {
      stream = await cancelable(
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: WEB_CAMERA_TARGET_FPS },
          },
        }),
        life.signal,
        stop,
      );
      if (life.signal.aborted) {
        stop(stream);
        throw interrupt();
      }
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState !== 'live') throw interrupt('no-track');
      track.addEventListener('ended', close, options);
      track.addEventListener('mute', close, options);
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await cancelable(video.play(), life.signal);
      return {
        stream,
        configured: track.getSettings(),
        signal: life.signal,
        close,
        measure: (duration) => measureFrames(track, video, life.signal, duration),
      };
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  },
};
