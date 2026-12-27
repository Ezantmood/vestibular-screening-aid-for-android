import type { ExamSession } from './types';

// The native recorder has no independent exposure witness. Neither batched
// Camera2 timestamps nor the diagnostic file average can authorize a trial.
// There is deliberately no setting, demo role or persisted flag to bypass this.
export function nativeMeasurementAvailable(): boolean {
  return false;
}

// Legacy rows remain readable as history. No existing Android ExamSession
// contains verifiable per-frame evidence for the independent 240 Hz target.
export function eligibleNativeResult(_session: ExamSession): boolean {
  return false;
}

export function requiresNativeMeasurement(screen: string) {
  return [
    'setup',
    'instructions',
    'calibrate',
    'run',
    'extended',
    'report',
    'battery-summary',
    'battery-item',
    'compare',
  ].includes(screen);
}
