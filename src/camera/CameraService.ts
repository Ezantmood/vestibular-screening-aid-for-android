import type { Subscribe } from './browserFrames';
import type { CameraEvidence } from './frameRate';

export interface FrameInfo {
  width: number;
  height: number;
  fps: number;
}

export interface CameraService {
  probeCapabilities(): Promise<FrameInfo[]>;
}

// Native Camera2 and browser capture have different capability discovery.
// Only the explicit live workflow may request a stream.
export interface CameraFeed {
  readonly stream: MediaStream;
  readonly configured: MediaTrackSettings;
  readonly signal: AbortSignal;
  connected(): boolean;
  subscribe: Subscribe;
  measure(durationMs: number): Promise<CameraEvidence>;
  close(): void;
}

export interface BrowserCameraService {
  open(
    video: HTMLVideoElement,
    signal: AbortSignal,
    facing?: 'user' | 'environment',
  ): Promise<CameraFeed>;
}
