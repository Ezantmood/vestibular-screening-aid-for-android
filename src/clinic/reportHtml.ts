import { fileRateText } from '../camera/fileRate';
import { flagLabel, readingFor, t, testInfo } from './copy';
import { logoMarkup } from './logo';
import { brandPaths, nativeSignalChart, tracePath } from './design';
import {
  hasMetricValue,
  metricText,
  resultDate,
  resultMetricLabel,
  resultQuality,
  signalLabel,
  traceAxes,
} from './reportValues';
import { worstFlag } from './rules';
import type { ClinicProfile, ExamSession, Lang, Patient } from './types';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const defaultMark =
  '<svg width="48" height="48" viewBox="0 0 128 128" aria-hidden="true">' +
  brandPaths.map(({ fill, d }) => `<path fill="${fill}" d="${d}"/>`).join('') +
  '</svg>';

function spark(session: ExamSession, lang: Lang): string {
  const width = 520;
  const height = 130;
  return traceAxes(session.testId)
    .map((axis) => {
      const chart = nativeSignalChart(session.trace, axis);
      if (!chart) return '';
      const { duration: lastT, lines: visible } = chart;
      const paths = visible
        .map((eye) => {
          const path = tracePath(eye.parts, width, height);
          const color = eye.eyeSide === 'left' ? '#087E8B' : '#9C4E0C';
          const dash = eye.eyeSide === 'right' ? ' stroke-dasharray="5 4"' : '';
          return `<path d="${path}" fill="none" stroke="${color}" stroke-width="2"${dash}/>`;
        })
        .join('');
      const label =
        lang === 'en' ? (axis === 'x' ? 'Horizontal' : 'Vertical') : axis === 'x' ? 'Ngang' : 'Dọc';
      const legend = visible
        .map((eye) =>
          eye.eyeSide === 'left'
            ? `<span style="color:#087E8B;border-bottom:2px solid">${lang === 'vi' ? 'Mắt trái' : 'Left eye'}</span>`
            : `<span style="color:#9C4E0C;border-bottom:2px dashed">${lang === 'vi' ? 'Mắt phải' : 'Right eye'}</span>`,
        )
        .join(', ');
      return `<p>${label} ${legend}</p>
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">${paths}</svg>
      <p class="muted">0 s - ${(lastT / 1000).toFixed(1)} s</p>`;
    })
    .join('');
}

const flagColor = { green: '#0E7C4A', yellow: '#A15C07', red: '#B42335', unscored: '#526A78' };

export function reportHtml(args: {
  profile: ClinicProfile | null;
  patient: Patient | null;
  session: ExamSession;
  additionalSessions?: readonly ExamSession[];
  disclaimer: string;
  logoDataUri?: string | null;
  lang?: Lang;
}): string {
  const { profile, patient, session, lang = 'en' } = args;
  const sections = [session, ...(args.additionalSessions ?? [])]
    .map((entry) => {
      const signal = signalLabel(lang, entry);
      const rows = entry.rows
        .filter(hasMetricValue)
        .map(
          (row) =>
            `<tr><td>${escapeHtml(resultMetricLabel(lang, row))}</td><td>${escapeHtml(metricText(lang, row))}</td><td style="color:${flagColor[row.flag]}">${row.flag === 'unscored' ? '' : escapeHtml(flagLabel(lang, row.flag))}</td></tr>`,
        )
        .join('');
      const interpretation = readingFor(lang, worstFlag(entry.rows.map((row) => row.flag)));
      return `<section>
      <h2>${escapeHtml(testInfo(lang, entry.testId).title)}</h2>
      <p class="muted">${escapeHtml(resultDate(entry.createdAt, lang))}, ${escapeHtml(entry.deviceModel)}${entry.durationMs === null ? '' : ', ' + (entry.durationMs / 1000).toFixed(1) + ' s'}${entry.fps === null ? '' : ', ' + escapeHtml(fileRateText(entry.fps)) + ' fps'}</p>
      <p>${escapeHtml(signal ?? resultQuality(lang, entry.quality))}</p>
      ${entry.normGroup ? `<p class="muted">${escapeHtml(t(lang, 'norm'))}: ${escapeHtml(t(lang, entry.normGroup === 'adult' ? 'adult' : 'older'))}</p>` : ''}
      ${spark(entry, lang)}
      ${rows ? `<table><tr><th>${lang === 'vi' ? 'Chỉ số' : 'Metric'}</th><th>${lang === 'vi' ? 'Kết quả' : 'Value'}</th><th>${lang === 'vi' ? 'Tham chiếu' : 'Reference'}</th></tr>${rows}</table>` : ''}
      ${worstFlag(entry.rows.map((row) => row.flag)) === 'unscored' ? '' : `<p>${escapeHtml(interpretation)}</p>`}
      ${entry.clinicianNote ? `<p class="note"><b>${escapeHtml(t(lang, 'note'))}</b> ${escapeHtml(entry.clinicianNote)}</p>` : ''}
    </section>`;
    })
    .join('');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>
    body { font-family: sans-serif; color: #142D3D; padding: 28px; }
    h1 { font-size: 22px; margin-bottom: 4px; } h2 { margin: 20px 0 6px; font-size: 17px; }
    p, td, th { font-size: 13px; line-height: 1.4; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    td, th { border-bottom: 1px solid #D8E5E9; text-align: left; padding: 6px 4px; }
    h2, tr, svg { break-inside: avoid; } .muted { color: #526A78; } .note { white-space: pre-wrap; }
  </style></head><body>
  ${logoMarkup(args.logoDataUri) || defaultMark}
  <h1>${escapeHtml(profile?.workplace || 'Vestibular Screening Aid')}</h1>
  <p>${escapeHtml([profile?.name, profile?.specialty].filter(Boolean).join(', '))}</p>
  <p><b>${escapeHtml(patient?.name || t(lang, 'anonymousPatient'))}</b>${escapeHtml(
    [patient?.externalId, patient?.birthDate]
      .filter(Boolean)
      .map((value) => ', ' + value)
      .join(''),
  )}</p>
  ${sections}
  <p class="muted">${escapeHtml(args.disclaimer)}</p>
  </body></html>`;
}
