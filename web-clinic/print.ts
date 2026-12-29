import { reviewable } from './capture/measurement';
import { retryCopy } from './capture/copy';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  analysisRateText,
  displayGapText,
  fpsText,
  eyeName,
  resultUnits,
  recordedAt,
} from './strings';
import fontkit from '@pdf-lib/fontkit';
import { testInfo } from '../src/clinic/copy';
import { tr, qualityName } from '../web/ui';
import { createReport } from '../web/pdf';
import type { Result, ChartView } from './records';

export async function clinicalPdf(entries: Result[], view: ChartView) {
  const lang = view.settings.language,
    tx = tr(lang);
  const first = entries[0];
  if (
    !first ||
    entries.length > 6 ||
    entries.some(
      (s) => s.trial !== first.trial || !reviewable(s) || (s.testId === 'npc' && s.npcCm === null),
    ) ||
    (entries.length > 1 && !first.batteryId) ||
    new Set(entries.map((s) => s.testId)).size !== entries.length ||
    entries.some(
      (s) =>
        s.source !== 'browser-camera' ||
        s.patientId !== first.patientId ||
        s.ownerUid !== first.ownerUid ||
        s.batteryId !== first.batteryId ||
        s.ownerUid === 'simulation' ||
        !s.evidence,
    )
  )
    throw Error('Mixed report');
  const owner = view.profile;
  const person = view.patients.find((p) => p.id === first.patientId && p.deletedAt === null);
  if (
    (first.patientId && !person) ||
    (first.ownerUid !== owner.uid &&
      (owner.role !== 'admin' || (first.trial && first.patientId === null))) ||
    (person && first.ownerUid !== person.ownerUid && first.ownerUid !== owner.uid)
  )
    throw Error('Record unavailable');
  const name = person?.name ?? tx('Anonymous', 'Ẩn danh');
  const short = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '…');
  const identifier = person && (person.externalId || person.birthDate);
  // Keep the whole identifier on each chart, including unusually long IDs.
  const chartLabel = !identifier
    ? short(name, 25)
    : identifier.length > 29
      ? identifier
      : identifier + ' | ' + short(name, 35 - identifier.length);
  const scope = (s: Result) => {
    const units = resultUnits(lang, s.rows);
    return [
      tx('Reference ', 'Mã lượt ') + s.id.slice(-8),
      eyeName(lang, s.mode),
      units && tx('Units ', 'Đơn vị ') + units,
    ]
      .filter(Boolean)
      .join(' | ');
  };
  const charts = await createReport({
    source: 'browser-camera',
    lang,
    logo: view.logo,
    name: chartLabel,
    details: tx('Timing estimated', 'Thời gian ước tính'),
    clinic: short(owner.workplace, 24),
    rows: entries.map((s) => ({
      ...s,
      clinicianNote: '',
      cameraScope: scope(s),
      cameraTime: recordedAt(s.createdAt, lang),
      deviceModel: fpsText(s.evidence.received) + ' FPS',
    })),
  });
  const doc = await PDFDocument.load(await charts.arrayBuffer());
  doc.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all(
    ['/400.ttf', '/700.ttf'].map(async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw Error('Font unavailable');
      return doc.embedFont(await r.arrayBuffer(), { features: { liga: false, clig: false } });
    }),
  );
  const ink = rgb(0.08, 0.21, 0.28),
    teal = rgb(0, 0.39, 0.37),
    muted = rgb(0.21, 0.34, 0.4);
  const W = 595.28,
    H = 841.89;
  let page = doc.insertPage(0, [W, H]),
    next = 1,
    y = 0;
  const personLine = [name, person?.externalId, person?.birthDate].filter(Boolean).join(' | ');
  function header() {
    page.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: teal });
    page.drawText('Vestibular Screening Aid', {
      x: 40,
      y: H - 50,
      font: bold,
      size: 15,
      color: ink,
    });
    page.drawText(
      first.trial ? tx('EXPERIMENTAL', 'THỬ NGHIỆM') : tx('RESEARCH PREVIEW', 'BẢN THỬ NGHIỆM'),
      {
        x: 415,
        y: H - 49,
        font: bold,
        size: 10,
        color: teal,
      },
    );
    page.drawText(
      tx(
        'Experimental camera workflow. Do not use for clinical decisions.',
        'Thử nghiệm camera. Không dùng cho quyết định y tế.',
      ),
      { x: 40, y: 34, font: bold, size: 9.4, color: teal },
    );
    page.drawText(tx('Notes ', 'Ghi chú ') + next, {
      x: 488,
      y: 34,
      font: regular,
      size: 9.4,
      color: muted,
    });
    y = 90;
    if (next > 1) {
      page.drawText(tx('Recording summary, continued', 'Tóm tắt lượt ghi tiếp theo'), {
        x: 40,
        y: H - y,
        font: bold,
        size: 15,
        color: ink,
      });
      y += 23;
      let title = chartLabel;
      while (bold.widthOfTextAtSize(title, 11) > 505) title = short(title, title.length - 1);
      page.drawText(title, { x: 40, y: H - y, font: bold, size: 11, color: teal });
      y += 26;
    }
  }
  header();
  function room(height: number) {
    if (y + height < 778) return;
    page = doc.insertPage(next++, [W, H]);
    header();
  }
  function paragraph(s: string, style: 'h1' | 'h2' | 'p' = 'p') {
    const font = style === 'p' ? regular : bold;
    const size = style === 'h1' ? 21 : style === 'h2' ? 12.4 : 10.2;
    const lineHeight = size + 5;
    room(style === 'h2' ? 52 : lineHeight);
    const flush = (v: string) => {
      room(lineHeight);
      page.drawText(v, {
        x: 40,
        y: H - y,
        font,
        size,
        color: style === 'h1' ? ink : style === 'h2' ? teal : muted,
      });
      y += lineHeight;
    };
    const chars = s
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007F\u202A-\u202E\u2066-\u2069]/g, ' ')
      .trim()
      .split(/\s+/u);
    let line = '';
    for (const word of chars) {
      if (line && font.widthOfTextAtSize(line + ' ' + word, size) > 512) {
        flush(line);
        line = '';
      }
      if (font.widthOfTextAtSize(word, size) > 512) {
        for (const c of word) {
          if (font.widthOfTextAtSize(line + c, size) > 512) {
            flush(line);
            line = '';
          }
          line += c;
        }
      } else line += (line ? ' ' : '') + word;
    }
    if (line) flush(line);
    y += 3;
  }
  paragraph(tx('Recording summary', 'Tóm tắt lượt ghi'), 'h1');
  const author = [owner.workplace, owner.name, owner.specialty].filter(Boolean).join(' | ');
  if (author) paragraph(author);
  paragraph(personLine, 'h2');
  paragraph(
    tx(
      'These recordings use browser camera data. Frame timing is estimated. The target is 120 received frames per second. No device or clinical accuracy is certified.',
      'Bản ghi sử dụng tín hiệu camera trình duyệt. Thời gian chỉ ước tính. Mục tiêu là 120 khung hình thực nhận mỗi giây. Chưa xác nhận thiết bị hoặc độ chính xác lâm sàng.',
    ),
  );
  for (const [i, s] of entries.entries()) {
    if (entries.length >= 5 && i === 3 && next === 1) room(H);
    y += 19;
    room(entries.length >= 3 ? 130 : 95);
    page.drawLine({
      start: { x: 40, y: H - y + 18 },
      end: { x: W - 40, y: H - y + 18 },
      color: rgb(0.8, 0.88, 0.88),
      thickness: 0.8,
    });
    paragraph(i + 1 + '. ' + testInfo(lang, s.testId).title + ' | ' + qualityName(lang, s), 'h2');
    const ev = s.evidence;
    const map =
      s.mapping === 'checked'
        ? tx('Checked mapping', 'Ánh xạ đã kiểm tra')
        : tx('Relative signal', 'Tín hiệu tương đối');
    paragraph([recordedAt(s.createdAt, lang), scope(s), map].join(' | '));
    if (s.capture?.invalidReason) paragraph(retryCopy(lang, s));
    if (s.trial && s.testId === 'npc' && s.npcCm !== null)
      paragraph(
        tx('NPC ruler distance ', 'Khoảng cách NPC theo thước ') + s.npcCm.toFixed(1) + ' cm',
      );
    if (s.clinicianNote) {
      if (entries.length < 3) paragraph(tx('Clinician note', 'Ghi chú chuyên viên'), 'h2');
      paragraph((entries.length >= 3 ? tx('Note  ', 'Ghi chú  ') : '') + s.clinicianNote);
    }
    if (entries.length < 3) paragraph(tx('Technical details', 'Thông tin kỹ thuật'), 'h2');
    paragraph(
      tx('FPS requested, configured, received', 'FPS yêu cầu, cấu hình, thực nhận') +
        '   ' +
        ev.requested +
        ' | ' +
        fpsText(ev.configured) +
        ' | ' +
        fpsText(ev.received) +
        ' | ' +
        (s.trial
          ? tx('Trial only. Timing unverified', 'Đo thử. Chưa xác minh thời gian')
          : tx('Frame checks passed', 'Đạt kiểm tra khung hình')),
    );
    if (s.capture) {
      paragraph(
        tx(
          'Video input, analysed frames, p95 tracking delay',
          'Đầu vào video, số khung phân tích, độ trễ p95',
        ) +
          '   ' +
          s.capture.width +
          ' × ' +
          s.capture.height +
          ' | ' +
          s.analysedFrames +
          ' | ' +
          (s.capture.p95LatencyMs?.toFixed(1) ?? '—') +
          ' ms',
      );
      const timing = [
        analysisRateText(s.analysedFrames, s.durationMs),
        displayGapText(s.capture.maxDisplayGapMs) + ' ms',
      ];
      if (entries.length >= 3) timing.unshift(String(s.calibration?.points ?? '—'));
      paragraph(
        (entries.length >= 3 ? tx('Alignment points | ', 'Điểm căn mắt | ') : '') +
          tx(
            'Analysed per second | max display gap',
            'Số khung phân tích mỗi giây | khoảng ngắt hiển thị dài nhất',
          ) +
          '   ' +
          timing.join(' | '),
      );
      if (entries.length >= 3 && ev.path === 'video-presentation')
        paragraph(
          tx(
            'Display frames only. Camera rate is unknown.',
            'Chỉ đếm khung hiển thị. Chưa biết tốc độ camera.',
          ),
        );
    }
    if (entries.length < 3) {
      paragraph(
        tx(
          'Frames | analysed | repeats | intervals over 12.5 ms',
          'Khung | đã phân tích | lặp | khoảng trên 12,5 ms',
        ) +
          '   ' +
          [ev.frames, s.analysedFrames, ev.duplicates, ev.gaps].join(' | '),
      );
      paragraph(
        tx('Longest interval', 'Khoảng cách khung lớn nhất') +
          '   ' +
          ev.longestGapMs.toFixed(2) +
          ' ms',
      );
      paragraph(
        ev.path === 'video-presentation'
          ? tx(
              'Display timestamps are limited by rendering. Sensor rate is unconfirmed.',
              'Mốc thời gian hiển thị bị giới hạn bởi tốc độ vẽ. Chưa xác nhận tốc độ cảm biến.',
            )
          : tx(
              'Frame counts use distinct timestamps received from the camera track.',
              'Đếm các mốc thời gian không trùng nhau nhận từ luồng camera.',
            ),
      );
      if (s.calibration)
        paragraph(
          tx('Calibration points | frames', 'Điểm hiệu chỉnh | khung hình') +
            '   ' +
            s.calibration.points +
            ' | ' +
            s.calibration.frames,
        );
    }
  }
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' });
}
