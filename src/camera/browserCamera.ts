import type { BrowserCameraService, CameraFeed } from './CameraService';
import { FrameRateMeter, WEB_CAMERA_TARGET_FPS, type CameraEvidence } from './frameRate';

import { frameSource, type Subscribe, type Subscription } from './browserFrames';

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

function measureFrames(
  subscribe: Subscribe,
  configured: number | null,
  durationMs: number,
): Promise<CameraEvidence> {
  return new Promise((resolve, reject) => {
    const meter = new FrameRateMeter();
    let active: Subscription | undefined;
    let first: number | undefined;
    const end = () => {
      clearTimeout(timer);
      active?.stop();
    };
    const fail = () => {
      end();
      reject(interrupt());
    };
    const timer = setTimeout(fail, durationMs + 3500);
    try {
      active = subscribe((frame) => {
        if (!meter.add(frame.timestampUs, frame.receivedMs)) return;
        first ??= frame.receivedMs;
        if (active && frame.receivedMs - first >= durationMs) {
          end();
          resolve(meter.report(active.path, configured));
        }
      }, fail);
    } catch (error) {
      end();
      reject(error);
    }
  });
}

export const browserCamera: BrowserCameraService = {
  async open(video, signal, facing = 'user'): Promise<CameraFeed> {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext)
      throw new DOMException('secure-camera-unavailable', 'NotSupportedError');
    if (signal.aborted || document.hidden) throw interrupt();
    const life = new AbortController();
    const options = { signal: life.signal };
    let stream: MediaStream | undefined;
    let openedTrack: MediaStreamTrack | undefined;
    const close = () => {
      if (life.signal.aborted) return;
      life.abort(interrupt());
      if (stream) stop(stream);
      // The original camera can still be live after removeTrack().
      if (openedTrack?.readyState === 'live') openedTrack.stop();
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
            // The chosen lens takes priority over speed. Optional constraint
            // sets keep a lower-rate technical preview usable on slower devices.
            advanced: [
              { facingMode: { exact: facing } },
              {
                frameRate: { min: WEB_CAMERA_TARGET_FPS },
                width: { min: 640 },
                height: { min: 480 },
              },
              { frameRate: { min: WEB_CAMERA_TARGET_FPS } },
            ],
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
      if (!track || track.readyState !== 'live' || stream.getTracks().length !== 1)
        throw interrupt('no-track');
      openedTrack = track;
      stream.addEventListener('addtrack', close, options);
      stream.addEventListener('removetrack', close, options);
      track.addEventListener('ended', close, options);
      track.addEventListener('mute', close, options);
      video.playsInline = true;
      video.muted = true;
      video.srcObject = stream;
      await cancelable(video.play(), life.signal);
      const configured = track.getSettings();
      const connected = () => {
        if (
          life.signal.aborted ||
          !stream ||
          stream !== video.srcObject ||
          track.readyState !== 'live' ||
          !track.enabled ||
          track.muted
        )
          return false;
        const tracks = stream.getTracks();
        if (tracks.length !== 1 || tracks[0] !== track) return false;
        const current = track.getSettings();
        return (
          current.deviceId === configured.deviceId && current.facingMode === configured.facingMode
        );
      };
      if (!connected()) throw interrupt('source');
      const frames = frameSource(track, video, life.signal);
      const subscribe: Subscribe = (receive, fail) =>
        frames((frame) => {
          if (!connected()) {
            close();
            return;
          }
          receive(frame);
        }, fail);
      return {
        stream,
        subscribe,
        configured,
        connected,
        signal: life.signal,
        close,
        measure: (duration) =>
          measureFrames(subscribe, track.getSettings().frameRate ?? null, duration),
      };
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  },
};
