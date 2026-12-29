import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import symbol from './symbol.svg';
import { flagLabel, testInfo, t } from '../src/clinic/copy';
import { colours, tracePath } from '../src/clinic/design';
import {
  hasMetricValue,
  metricText,
  resultMetricLabel,
  traceAxes,
} from '../src/clinic/reportValues';
import type { ExamSession, Lang } from '../src/clinic/types';
import { chartData, qualityName, seriesName, tr } from './ui';
import type { DisplaySample } from '../src/clinic/assessment';

export type WebResult = ExamSession & {
  source: 'simulation' | 'browser-camera';
  display?: DisplaySample[];
  capture?: { invalidReason?: string };
  cameraScope?: string;
  cameraTime?: string;
};
export type PrintJob = {
  rows: WebResult[];
  lang: Lang;
  name: string;
  source: WebResult['source'];
  details?: string;
  clinic?: string;
  logo?: string;
};

function hex(value: string) {
  const int = parseInt(value.slice(1), 16);
  return rgb((int >> 16) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255);
}
async function load(url: string) {
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('Report font unavailable');
  return response.arrayBuffer();
}
function safe(text: string) {
  return text
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim();
}

export async function createReport({ rows, lang, name, source, details, clinic, logo }: PrintJob) {
  const simulation = source === 'simulation';
  if (
    !rows.length ||
    (simulation &&
      (new Set(rows.map((r) => r.testId)).size !== rows.length ||
        rows.some(
          (r) =>
            r.normGroup !== rows[0].normGroup ||
            (r.testId === 'npc' &&
              (rows.length !== 1 || (r.quality !== 'INVALID' && r.npcCm === null))),
        ))) ||
    rows.some(
      (r) =>
        r.source !== source ||
        (simulation && (r.patientId !== null || r.ownerUid !== 'simulation' || r.fps !== null)),
    )
  )
    throw new Error('Report context mismatch');
  const tx = tr(lang),
    doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all(
    ['/400.ttf', '/700.ttf'].map(async (url) =>
      doc.embedFont(await load(url), { subset: false, features: { liga: false, clig: false } }),
    ),
  );
  const W = 595.28,
    H = 841.89,
    edge = 39,
    width = W - 2 * edge;
  const ink = colours.ink,
    muted = colours.muted,
    green = colours.primary,
    pale = '#E6F5F1',
    line = '#D6E5E5';
  const flags = { red: '#9F2534', yellow: '#804812', green: '#096741', unscored: muted };
  const brand = simulation ? 'Vestibular Screening Aid' : clinic || 'Vestibular Screening Aid';
  const label = simulation
    ? tx('SIMULATED DATA', 'DỮ LIỆU MÔ PHỎNG')
    : rows[0].trial
      ? tx('EXPERIMENTAL', 'THỬ NGHIỆM')
      : tx('RESEARCH PREVIEW', 'BẢN THỬ NGHIỆM');
  const disclaimer = simulation
    ? tx(
        'Simulated eye signals. For evaluation only. Do not use for clinical decisions.',
        'Tín hiệu mắt mô phỏng. Chỉ dùng để đánh giá phần mềm. Không dùng cho quyết định y tế.',
      )
    : tx(
        'Experimental recording. The accuracy of the method has not been clinically validated.',
        'Bản ghi thử nghiệm. Độ chính xác chưa được xác nhận lâm sàng.',
      );
  const logoImg =
    !simulation && logo?.startsWith('data:image/png;base64,')
      ? await doc.embedPng(logo)
      : !simulation && logo?.startsWith('data:image/jpeg;base64,')
        ? await doc.embedJpg(logo)
        : null;
  // Read the same bundled paths as the Web header. A custom clinic image still takes priority.
  const mark = new DOMParser().parseFromString(symbol, 'image/svg+xml');
  const paths = Array.from(mark.querySelectorAll('path'), (path) => ({
    d: path.getAttribute('d')!,
    fill: hex(path.getAttribute('fill')!),
  }));
  doc.setTitle(label + ' | Vestibular Screening Aid');
  doc.setAuthor('Vestibular Screening Aid');
  doc.setLanguage(lang === 'vi' ? 'vi' : 'en-AU');
  for (const [index, session] of rows.entries()) {
    const page = doc.addPage([W, H]);
    const box = (x: number, top: number, w: number, h: number, bg: string) =>
      page.drawRectangle({ x, y: H - top - h, width: w, height: h, color: hex(bg) });
    const rule = (top: number) => box(edge, top, width, 0.7, line);
    function word(
      value: string,
      x: number,
      top: number,
      size = 10,
      color: string = ink,
      font: PDFFont = regular,
      max = width,
    ) {
      const clean = safe(value);
      const measured = font.widthOfTextAtSize(clean, size);
      const actual = measured > max ? (size * max) / measured : size;
      if (actual < 7.2) throw new Error('Text would be unreadable');
      page.drawText(clean, { x, y: H - top - actual, font, size: actual, color: hex(color) });
    }
    function paragraph(
      value: string,
      top: number,
      size: number,
      max: number,
      font: PDFFont = regular,
      x = edge,
    ) {
      const words = safe(value).split(/\s+/u);
      const lines: string[] = [];
      let current = '';
      for (const entry of words) {
        if (font.widthOfTextAtSize((current + ' ' + entry).trim(), size) > max) {
          if (current) lines.push(current);
          current = '';
        }
        for (const char of (current ? ' ' : '') + entry) {
          if (font.widthOfTextAtSize(current + char, size) > max) {
            lines.push(current);
            current = '';
          }
          current += char;
        }
      }
      if (current) lines.push(current);
      for (const [i, text] of lines.entries())
        word(text, x, top + i * (size + 4), size, muted, font, max);
      return top + lines.length * (size + 4);
    }
    box(0, 0, W, 6, green);
    if (logoImg) {
      const fit = logoImg.scaleToFit(50, 33);
      page.drawImage(logoImg, { x: edge, y: H - 61, width: fit.width, height: fit.height });
    } else {
      for (const { d, fill } of paths)
        page.drawSvgPath(d, { x: edge, y: H - 26, scale: 38 / 128, color: fill });
    }
    word(brand, edge + (logoImg ? 58 : 46), 35, 14, ink, bold, 288);
    box(W - edge - 150, 29, 150, 32, pale);
    word(label, W - edge - 137, 39, 9.7, green, bold, 126);
    rule(76);
    word(tx('EYE MOVEMENT REPORT', 'BÁO CÁO VẬN NHÃN'), edge, 94, 9.4, green, bold);
    if (!simulation && session.cameraScope)
      word(session.cameraScope, edge + 182, 94, 9.4, green, bold, width - 182);
    word(testInfo(lang, session.testId).title, edge, 112, 24, ink, bold);
    word(
      (simulation ? tx('Sample profile', 'Hồ sơ mẫu') : tx('Record', 'Hồ sơ')) + '  |  ' + name,
      edge,
      152,
      10.6,
      ink,
      bold,
      simulation ? 302 : width - 152,
    );
    word(
      session.cameraTime ?? session.createdAt.slice(0, 16).replace('T', ' ') + ' UTC',
      W - edge - 144,
      152,
      9.6,
      muted,
      regular,
      144,
    );
    const group = t(lang, session.normGroup === 'older-adult' ? 'older' : 'adult');
    const duration =
      session.durationMs === null ? '' : (session.durationMs / 1000).toFixed(1) + ' s';
    const meta = simulation
      ? [group, tx('Sample playback', 'Phát mẫu'), duration]
      : [
          details,
          session.trial ? tx('Experimental', 'Thử nghiệm') : group,
          session.deviceModel,
          duration,
        ];
    word(meta.filter(Boolean).join('   |   '), edge, 171, 9.4, muted, regular, width);
    const invalid = session.quality === 'INVALID',
      limited = session.quality === 'POOR_DATA';
    box(edge, 197, width, 36, invalid ? '#FCEBEE' : limited ? '#FFF3D9' : pale);
    word(
      qualityName(lang, session),
      edge + 12,
      208,
      10.6,
      invalid ? flags.red : limited ? flags.yellow : green,
      bold,
      220,
    );
    if (session.signal && !(invalid && simulation))
      word(
        (session.signal.observedMs / 1000).toFixed(1) +
          ' s  |  ' +
          (simulation
            ? tx('Usable signal', 'Tín hiệu dùng được')
            : tx('Tracked signal', 'Tín hiệu theo dõi')),
        edge + 280,
        208,
        10,
        ink,
        regular,
        220,
      );
    const axes = traceAxes(session.testId);
    let cursor = 252;
    if (!invalid) {
      for (const axis of axes) {
        const series = chartData(session, axis);
        word(
          axis === 'x'
            ? tx('Horizontal position', 'Vị trí ngang')
            : tx('Vertical position', 'Vị trí dọc'),
          edge,
          cursor,
          10.6,
          ink,
          bold,
        );
        for (const [k, item] of series.entries()) {
          const x = edge + 232 + k * 95;
          const dashArray =
            item.eyeSide === 'left' ? [] : item.eyeSide === 'right' ? [4, 3] : [1, 3];
          page.drawLine({
            start: { x, y: H - cursor - 7 },
            end: { x: x + 17, y: H - cursor - 7 },
            color: hex(item.colour),
            thickness: 1.5,
            dashArray,
          });
          word(seriesName(lang, item.eyeSide), x + 22, cursor, 8.5, muted, regular, 64);
        }
        const height = axes.length > 1 ? 76 : 119;
        cursor += 23;
        for (let j = 0; j < 5; j++) rule(cursor + (height * j) / 4);
        for (const item of series) {
          page.drawSvgPath(tracePath(item.parts, width, height), {
            x: edge,
            y: H - cursor,
            borderColor: hex(item.colour),
            borderWidth: item.eyeSide === 'target' ? 1.1 : 1.65,
            borderDashArray:
              item.eyeSide === 'left' ? [] : item.eyeSide === 'right' ? [5, 3] : [1, 3],
          });
        }
        const seconds = (session.durationMs ?? 10000) / 1000;
        for (let i = 0; i <= 5; i++)
          word(
            +((i * seconds) / 5).toFixed(1) + ' s',
            edge + (width * i) / 5 - (i === 5 ? 22 : i ? 8 : 0),
            cursor + height + 5,
            8.6,
            muted,
          );
        cursor += height + 37;
      }
    } else
      cursor =
        paragraph(
          session.capture?.invalidReason
            ? tx(
                'Recording quality checks failed. See the recording summary and repeat the trial.',
                'Lượt ghi không đạt. Xem tóm tắt bản ghi và thực hiện lại.',
              )
            : tx(
                'Too little eye signal was observed. Repeat the test to calculate eye metrics.',
                'Không đủ tín hiệu mắt. Thực hiện lại bài để tính chỉ số.',
              ),
          cursor,
          11,
          width,
        ) + 12;
    if (!invalid && session.rows.length) {
      box(edge, cursor, width, 26, '#F1F6F6');
      // Technical camera results are ungraded. Reserve a band column only for simulation.
      const valueX = simulation ? edge + 259 : W - edge - 165;
      word(tx('Metric', 'Chỉ số'), edge + 8, cursor + 7, 9.5, ink, bold);
      word(tx('Value', 'Kết quả'), valueX, cursor + 7, 9.5, ink, bold);
      if (simulation) word(tx('Band', 'Ngưỡng'), edge + 424, cursor + 7, 9.5, ink, bold);
      cursor += 26;
      for (const row of session.rows) {
        word(
          resultMetricLabel(lang, row),
          edge + 8,
          cursor + 7,
          9.8,
          ink,
          regular,
          valueX - edge - 15,
        );
        word(metricText(lang, row), valueX, cursor + 7, 9.8, ink, bold, 157);
        if (simulation && hasMetricValue(row))
          word(
            row.flag === 'unscored' ? '—' : flagLabel(lang, row.flag),
            edge + 424,
            cursor + 7,
            9.1,
            flags[row.flag],
            bold,
            88,
          );
        cursor += 27;
        rule(cursor);
      }
    }
    cursor += 13;
    if (session.testId === 'npc' && !invalid)
      cursor =
        paragraph(
          session.npcCm === null
            ? tx(
                'No ruler reading is available. Distance is not calculated from video.',
                'Không có số đo bằng thước. Khoảng cách không được tính từ video.',
              )
            : simulation
              ? tx(
                  'The ruler value is a manually entered example. No distance was measured by camera.',
                  'Số đo thước là ví dụ nhập tay. Camera không đo khoảng cách.',
                )
              : tx(
                  'Distance was entered manually from a ruler.',
                  'Khoảng cách được nhập bằng tay từ thước.',
                ),
          cursor,
          9.7,
          width,
          bold,
        ) + 5;
    if (limited)
      cursor =
        paragraph(
          simulation && session.testId === 'npc'
            ? tx(
                'The signal gap obscures the break. Break and recovery times are unavailable.',
                'Gián đoạn trùng lúc mất hội tụ. Không xác định được hai mốc thời gian.',
              )
            : tx(
                'Only supported intervals are analysed. Missing intervals are left blank.',
                'Chỉ phân tích đoạn có đủ dữ liệu. Khoảng mất tín hiệu được để trống.',
              ),
          cursor,
          9.5,
          width,
        ) + 5;
    if (!simulation && session.clinicianNote)
      cursor = paragraph(session.clinicianNote, cursor, 9.5, width) + 5;
    if (cursor > 739) throw new Error('Report too long for one page');
    rule(746);
    paragraph(
      invalid
        ? tx(
            'No metrics or curves are available for this test.',
            'Bài này không có chỉ số hoặc đồ thị kết quả.',
          )
        : simulation
          ? tx(
              'Colours use trial thresholds. The curves show relative positions.',
              'Màu chỉ ngưỡng thử nghiệm. Đường biểu diễn vị trí tương đối.',
            )
          : tx(
              'The curves show relative positions. Clinical grading is disabled.',
              'Đường biểu diễn vị trí tương đối. Đã tắt phân loại lâm sàng.',
            ),
      758,
      9.2,
      width,
    );
    word(disclaimer, edge, 779, 9.2, green, bold, width);
    word('Vestibular Screening Aid   |   0.5.1', edge, 804, 8.5, muted);
    word(index + 1 + ' / ' + rows.length, W - edge - 32, 804, 8.5, muted, bold);
  }
  const binary = await doc.save();
  return new Blob([new Uint8Array(binary)], { type: 'application/pdf' });
}

export function download(blob: Blob, filename: string) {
  const link = document.createElement('a');
  const object = URL.createObjectURL(blob);
  link.href = object;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(object), 30000);
  }
}
