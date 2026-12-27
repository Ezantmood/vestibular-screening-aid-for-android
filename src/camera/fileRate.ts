/** MediaFormat duration includes the last sample. This is a file average
 * only. Never substitute it for exposure or receiver timing. */
export function fileRate(samples: number | null, durationUs: number | null) {
  return samples !== null &&
    Number.isSafeInteger(samples) &&
    samples > 1 &&
    durationUs !== null &&
    Number.isSafeInteger(durationUs) &&
    durationUs > 0
    ? (samples * 1000000) / durationUs
    : null;
}

/** Do not round a below-threshold value up, even in technical text. */
export function fileRateText(hz: number | null) {
  if (hz === null || !Number.isFinite(hz) || hz <= 0) return '—';
  const units = Math.trunc(hz * 100);
  const shown = units / 100;
  if (shown === 0) return '<0.01';
  return String(shown > hz ? (units - 1) / 100 : shown);
}
