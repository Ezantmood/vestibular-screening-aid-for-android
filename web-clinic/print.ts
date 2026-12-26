import { PDFDocument, rgb } from 'pdf-lib';
import { fpsText } from './strings';
import fontkit from '@pdf-lib/fontkit';
import { testInfo } from '../src/clinic/copy';
import { tr } from '../web/ui';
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
    (first.ownerUid !== owner.uid && owner.role !== 'admin') ||
    (person && first.ownerUid !== person.ownerUid && first.ownerUid !== owner.uid)
  )
    throw Error('Record unavailable');
  const name = person?.name ?? tx('Anonymous', 'Ẩn danh');
  const short = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '…');
  const charts = await createReport({
    source: 'browser-camera',
    lang,
    logo: view.logo,
    name: short(name, 25),
    details: tx('Timing estimated', 'Thời gian ước tính'),
    clinic: short(owner.workplace, 24),
    rows: entries.map((s) => ({
      ...s,
      clinicianNote: '',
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
  function header() {
    page.drawRectangle({ x: 0, y: H - 7, width: W, height: 7, color: teal });
    page.drawText('Vestibular Screening Aid', {
      x: 40,
      y: H - 50,
      font: bold,
      size: 15,
      color: ink,
    });
    page.drawText(tx('RESEARCH PREVIEW', 'BẢN THỬ NGHIỆM'), {
      x: 415,
      y: H - 49,
      font: bold,
      size: 10,
      color: teal,
    });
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
  paragraph(
    [owner.workplace, owner.name, owner.specialty].filter(Boolean).join(' / ') ||
      'Vestibular Screening Aid',
  );
  paragraph([name, person?.externalId, person?.birthDate].filter(Boolean).join(' / '), 'h2');
  paragraph(
    tx(
      'The following charts use browser camera data. Frame timing is estimated. The target is 120 received frames per second. No device or clinical accuracy is certified.',
      'Biểu đồ sử dụng tín hiệu camera trình duyệt. Thời gian chỉ ước tính. Mục tiêu là 120 khung hình thực nhận mỗi giây. Chưa xác nhận thiết bị hoặc độ chính xác lâm sàng.',
    ),
  );
  for (const [i, s] of entries.entries()) {
    y += 14;
    room(95);
    paragraph(i + 1 + '. ' + testInfo(lang, s.testId).title, 'h2');
    const ev = s.evidence;
    const eyes =
      s.mode === 'both'
        ? tx('Both eyes', 'Hai mắt')
        : s.mode === 'left'
          ? tx('Left eye', 'Mắt trái')
          : tx('Right eye', 'Mắt phải');
    const map =
      s.mapping === 'checked'
        ? tx('Checked mapping', 'Ánh xạ đã kiểm tra')
        : tx('Relative signal', 'Tín hiệu tương đối');
    paragraph([s.createdAt.slice(0, 19).replace('T', ' ') + ' UTC', eyes, map].join(' / '));
    paragraph(
      tx('FPS requested, configured, received', 'FPS yêu cầu, cấu hình, thực nhận') +
        '   ' +
        ev.requested +
        ' / ' +
        fpsText(ev.configured) +
        ' / ' +
        fpsText(ev.received) +
        '     ' +
        (ev.result === 'below-target'
          ? tx('Below target', 'Dưới mục tiêu')
          : tx('Unverified', 'Chưa xác nhận')),
    );
    if (entries.length < 3) {
      paragraph(
        tx(
          'Unique frames / analysed / duplicated / gaps',
          'Khung riêng / đã phân tích / lặp / gián đoạn',
        ) +
          '   ' +
          [ev.frames, s.analysedFrames, ev.duplicates, ev.gaps].join(' / '),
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
          tx('Calibration points / frames', 'Điểm hiệu chỉnh / khung hình') +
            '   ' +
            s.calibration.points +
            ' / ' +
            s.calibration.frames,
        );
    }
    if (s.clinicianNote) {
      if (entries.length < 3) paragraph(tx('Clinician note', 'Ghi chú chuyên viên'), 'h2');
      paragraph(s.clinicianNote);
    }
  }
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' });
}
