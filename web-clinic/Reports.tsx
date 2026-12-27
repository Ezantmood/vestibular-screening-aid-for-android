import { measured } from './capture/measurement';
import { useState, useEffect, useRef } from 'react';
import { Download, ExternalLink, Share2, FileText } from 'lucide-react';
import { testInfo, readingFor } from '../src/clinic/copy';
import { worstFlag } from '../src/clinic/rules';
import {
  resultDate,
  metricText,
  resultMetricLabel,
  hasMetricValue,
} from '../src/clinic/reportValues';
import { Findings, GoBack, tr } from '../web/ui';
import type { Result } from './records';
import { useClinic } from './context';
import { retryCopy } from './capture/copy';
import { analysisRateText, displayGapText, fpsText } from './strings';
import { playConfirmation } from './services';

export function LabExport({
  entries,
  draftPending = false,
}: {
  entries: Result[];
  draftPending?: boolean;
}) {
  const { view, lang, busy, notify, commit } = useClinic(),
    tx = tr(lang);
  const [making, setMaking] = useState(false);
  const [file, setFile] = useState<{ file: File; url: string } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );
  if (
    !entries.length ||
    entries.some((entry) => !measured(entry) || (entry.testId === 'npc' && entry.npcCm === null))
  )
    return (
      <p role="status" data-testid="export-blocked">
        {tx('PDF unavailable for unverified recordings.', 'Không xuất PDF cho lượt chưa xác minh.')}
      </p>
    );
  const onGet = async () => {
    // A pending autosave can change the chart revision while the PDF is
    // rendering. Start only after that exact draft has been acknowledged.
    if (busy || making || draftPending || !entries.length) return;
    setMaking(true);
    try {
      const { clinicalPdf } = await import('./print');
      const pdf = new File(
        [await clinicalPdf(entries, view)],
        'vestibular-browser-preview-' + lang + '.pdf',
        { type: 'application/pdf' },
      );
      if (!active.current) return;
      if (
        !(await commit({
          type: 'export',
          test: entries.map((r) => r.testId).join('/'),
          patientId: entries[0].patientId,
        })) ||
        !active.current
      )
        return;
      const url = URL.createObjectURL(pdf);
      setFile({ file: pdf, url });
      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.name;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (view.settings.confirmationSound) playConfirmation();
    } catch {
      if (active.current)
        notify(
          tx(
            'Could not create the report. Check local storage and retry.',
            'Chưa tạo được báo cáo. Kiểm tra lưu trữ rồi thử lại.',
          ),
          true,
        );
    } finally {
      if (active.current) setMaking(false);
    }
  };
  async function share() {
    if (!file) return;
    try {
      await navigator.share({ files: [file.file], title: 'Vestibular Screening Aid' });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        notify(
          tx(
            'Use the downloaded PDF to share from Files.',
            'Chia sẻ bản PDF vừa tải từ thư mục tệp.',
          ),
          true,
        );
    }
  }
  return (
    <div className="stack exports">
      <div className="action-line">
        <button
          data-testid="export"
          aria-describedby={draftPending ? 'draft-state' : undefined}
          disabled={busy || making || draftPending}
          onClick={() => void onGet()}
        >
          <Download />
          {making ? tx('Preparing…', 'Đang tạo…') : tx('Download PDF', 'Tải PDF')}
        </button>
        {file && (
          <a className="plain open-pdf" target="_blank" href={file.url} rel="noreferrer">
            <ExternalLink />
            {tx('Open or print', 'Mở hoặc in')}
          </a>
        )}
        {file && navigator.canShare?.({ files: [file.file] }) && (
          <button className="secondary" onClick={() => void share()}>
            <Share2 />
            {tx('Share', 'Chia sẻ')}
          </button>
        )}
      </div>
      <small>
        {tx(
          'The PDF contains the selected details and notes. Downloaded files remain on your device after sign-out.',
          'PDF có thông tin và ghi chú đã chọn. Tệp đã tải vẫn ở trên máy sau khi đăng xuất.',
        )}
      </small>
    </div>
  );
}

export function TechnicalResult({ entry }: { entry: Result }) {
  const { lang } = useClinic(),
    tx = tr(lang);
  const evidence = entry.evidence;
  const verified = measured(entry);
  if (!verified)
    return (
      <section className="stack" data-testid="legacy-result">
        <h2>{testInfo(lang, entry.testId).title}</h2>
        <small>{resultDate(entry.createdAt, lang)}</small>
        <p className="notice" role="status">
          {tx(
            'Previous recording without verified 120 FPS. Excluded from measurements, comparisons and new reports.',
            'Lượt cũ chưa xác minh 120 FPS. Không dùng để đo, so sánh hoặc lập báo cáo mới.',
          )}
        </p>
        <details className="diagnostics">
          <summary>{tx('Technical details', 'Thông tin kỹ thuật')}</summary>
          <p>
            {tx('Observed rate', 'Tốc độ quan sát')} · {fpsText(evidence.received)} FPS
          </p>
          <p>
            {tx('Analysed frames', 'Khung đã phân tích')} · {entry.analysedFrames}
          </p>
        </details>
      </section>
    );
  const worst = worstFlag(entry.rows.map((r) => r.flag));
  const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2));
  return (
    <div className="stack" data-testid="lab-result">
      <div className="line">
        <h2>{testInfo(lang, entry.testId).title}</h2>
        <small>{resultDate(entry.createdAt, lang)}</small>
      </div>
      <p className="notice">
        {tx(
          'Experimental camera recording. Timing is estimated.',
          'Bản ghi camera thử nghiệm. Thời gian chỉ ước tính.',
        )}{' '}
        {entry.mode === 'both'
          ? tx('Both eyes.', 'Hai mắt.')
          : entry.mode === 'left'
            ? tx('Left eye only.', 'Chỉ mắt trái.')
            : tx('Right eye only.', 'Chỉ mắt phải.')}{' '}
        {entry.mapping === 'checked'
          ? tx('Checked screen mapping.', 'Đã kiểm tra ánh xạ màn hình.')
          : tx('Relative positions only.', 'Chỉ có vị trí tương đối.')}
      </p>
      {entry.capture && (
        <p className="notice" data-testid="rate-result">
          {tx('120 FPS frame checks passed.', 'Đạt kiểm tra khung hình 120 FPS.')}{' '}
          {tx(
            'Technical values only. No clinical grading.',
            'Chỉ báo số liệu kỹ thuật. Không phân loại lâm sàng.',
          )}
        </p>
      )}
      {entry.capture?.invalidReason && <p role="alert">{retryCopy(lang, entry)}</p>}
      {entry.capture &&
        entry.quality !== 'INVALID' &&
        entry.testId !== 'npc' &&
        !entry.rows.some(hasMetricValue) && (
          <p role="status">
            {tx(
              'No response met the calculation criteria. Check the directions and repeat the test.',
              'Không có đáp ứng đủ điều kiện tính toán. Kiểm tra hướng dẫn và thực hiện lại.',
            )}
          </p>
        )}
      <Findings lang={lang} session={entry} />
      {worst !== 'unscored' && <p>{readingFor(lang, worst)}</p>}
      {entry.testId === 'npc' && entry.npcCm !== null && (
        <p>
          {tx(
            'The distance was entered manually from a ruler.',
            'Khoảng cách được nhập tay từ thước.',
          )}
        </p>
      )}
      <details className="diagnostics">
        <summary>
          {tx('Recording details', 'Thông tin bản ghi')} / {fpsText(evidence.received)} FPS
        </summary>
        <dl className="record-summary">
          {[
            [
              tx('Requested / configured / received FPS', 'FPS yêu cầu / cấu hình / thực nhận'),
              [evidence.requested, fpsText(evidence.configured), fpsText(evidence.received)].join(
                ' / ',
              ),
            ],
            [
              tx('Frames / repeats / intervals over 12.5 ms', 'Khung / lặp / khoảng trên 12,5 ms'),
              [evidence.frames, evidence.duplicates, evidence.gaps].join(' / '),
            ],
            [tx('Analysed frames', 'Số khung đã phân tích'), String(entry.analysedFrames)],
            ...(entry.capture
              ? [
                  [
                    tx('Video input size', 'Kích thước đầu vào'),
                    entry.capture.width + ' × ' + entry.capture.height,
                  ],
                  [
                    tx('Analysed per second', 'Số khung phân tích mỗi giây'),
                    analysisRateText(entry.analysedFrames, entry.durationMs),
                  ],
                  [
                    tx('Tracking latency, median / p95', 'Độ trễ theo dõi, trung vị / p95'),
                    fmt(entry.capture.medianLatencyMs) +
                      ' / ' +
                      fmt(entry.capture.p95LatencyMs) +
                      ' ms',
                  ],
                  [
                    tx(
                      'Frames without analysis / repeated images',
                      'Khung chưa phân tích / ảnh lặp',
                    ),
                    entry.capture.dropped + ' / ' + entry.capture.sameImages,
                  ],
                  [
                    tx(
                      'Drawn frames / longest display gap',
                      'Khung hiển thị / khoảng ngắt dài nhất',
                    ),
                    entry.capture.displayFrames +
                      ' / ' +
                      displayGapText(entry.capture.maxDisplayGapMs) +
                      ' ms',
                  ],
                  [tx('Result preparation', 'Xử lý kết quả'), fmt(entry.processingMs) + ' ms'],
                ]
              : []),
            [
              tx('Longest frame interval', 'Khoảng cách khung lớn nhất'),
              fmt(evidence.longestGapMs) + ' ms',
            ],
            [
              tx('Observation source', 'Nguồn quan sát'),
              evidence.path === 'track-processor'
                ? tx('Camera track', 'Luồng camera')
                : tx(
                    'Video display, limited by rendering',
                    'Khung hiển thị, giới hạn bởi màn hình',
                  ),
            ],
            [
              tx('Minimum frames per second', 'Ít khung nhất trong một giây'),
              String(entry.proof?.minimumInSecond),
            ],
            [
              tx('Sensor cadence', 'Nhịp cảm biến'),
              fpsText(entry.proof?.sensorHz ?? null) + ' FPS',
            ],
            [tx('Calibration points', 'Điểm hiệu chỉnh'), String(entry.calibration?.points ?? 0)],
            [
              tx('Target of 120 received FPS', 'Mục tiêu 120 FPS thực nhận'),
              tx('Frame checks passed', 'Đạt kiểm tra khung hình'),
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
export function SavedReport({ item, back }: { item: Result; back: () => void }) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const [note, setNote] = useState(item.clinicianNote);
  const [all, setAll] = useState(false);
  const person = view.patients.find((p) => p.id === item.patientId);
  const battery = item.batteryId
    ? view.sessions
        .filter(
          (r) =>
            r.batteryId === item.batteryId &&
            r.patientId === item.patientId &&
            r.ownerUid === item.ownerUid,
        )
        .reverse()
    : [];
  return (
    <section className="narrow stack">
      <GoBack lang={lang} onClick={back} label={tx('Back to history', 'Về lịch sử')} />
      <h1>{person?.name ?? tx('Anonymous', 'Ẩn danh')}</h1>
      <article className="sheet stack">
        <TechnicalResult entry={item} />
        <label>
          {tx('Clinician note', 'Ghi chú chuyên viên')}
          <textarea
            data-testid="session-note"
            rows={4}
            maxLength={2000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {note !== item.clinicianNote ? (
          <button
            data-testid="save-note"
            disabled={busy}
            onClick={() =>
              void commit({ type: 'note', id: item.id, note }, true).then((ok) => {
                if (ok) setNote(note.trim());
              })
            }
          >
            {tx('Save note', 'Lưu ghi chú')}
          </button>
        ) : (
          <>
            {battery.length > 1 && (
              <label className="check">
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
                {tx('Include the entire set', 'Xuất cả bộ bài')}
              </label>
            )}
            <LabExport
              key={lang + String(all) + item.id + item.clinicianNote}
              entries={all ? battery : [item]}
            />
          </>
        )}
      </article>
    </section>
  );
}

export function Trends({ id, back }: { id: string; back: () => void }) {
  const { view, lang } = useClinic(),
    tx = tr(lang);
  const list = view.sessions.filter((r) => r.patientId === id && measured(r)).reverse();
  const options = new Map<string, string>();
  const pairs = list.flatMap((r) =>
    r.rows
      .filter(
        (row) =>
          hasMetricValue(row) && Number.isFinite(Number(row.value)) && r.quality !== 'INVALID',
      )
      .map((row) => {
        const key = JSON.stringify([
          r.testId,
          row.id,
          row.unit,
          row.source ?? '',
          row.label,
          r.mapping,
          r.mode,
          r.normGroup,
        ]);
        const label = [
          testInfo(lang, r.testId).title,
          resultMetricLabel(lang, row),
          r.mode === 'both'
            ? tx('Both eyes', 'Hai mắt')
            : r.mode === 'left'
              ? tx('Left eye', 'Mắt trái')
              : tx('Right eye', 'Mắt phải'),
          r.mapping === 'checked' ? tx('Screen', 'Màn hình') : tx('Relative', 'Tương đối'),
          r.normGroup === 'older-adult' ? tx('Older adult', 'Cao tuổi') : tx('Adult', 'Người lớn'),
        ].join(' / ');
        options.set(key, label);
        return {
          key,
          time: Date.parse(r.createdAt),
          session: r,
          value: Number(row.value),
          label: metricText(lang, row),
        };
      }),
  );
  const [choice, pick] = useState(() => {
    const count = new Map<string, number>();
    for (const pair of pairs) count.set(pair.key, (count.get(pair.key) ?? 0) + 1);
    return [...options.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0))[0] ?? '';
  });
  const series = pairs.filter((v) => v.key === choice);
  const lo = Math.min(...series.map((p) => p.value)),
    hi = Math.max(...series.map((p) => p.value));
  const span = series.length > 1 ? series.at(-1)!.time - series[0].time : 0;
  const coords = series.map((p, i) => [
    20 + 560 * (span ? (p.time - series[0].time) / span : i / Math.max(1, series.length - 1)),
    hi === lo ? 98 : 168 - (139 * (p.value - lo)) / (hi - lo),
  ]);
  return (
    <div className="narrow stack">
      <GoBack lang={lang} onClick={back} label={tx('Record', 'Hồ sơ')} />
      <h1>{tx('Compare results', 'So sánh kết quả')}</h1>
      <h2>{view.patients.find((p) => p.id === id)?.name}</h2>
      <article className="sheet stack">
        {options.size > 0 && (
          <label>
            {tx('Comparable series', 'Chuỗi cùng điều kiện')}
            <select value={choice} onChange={(e) => pick(e.target.value)}>
              {Array.from(options).map(([k, label]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <p>
          {tx(
            'Only results with matching tests, units, methods, eyes and reference groups appear together.',
            'Chỉ so cùng bài, đơn vị, phương pháp, bên mắt và nhóm tham chiếu.',
          )}
        </p>
        {series.length < 2 ? (
          <div className="empty">
            <FileText />
            <p>{tx('Two comparable results are needed.', 'Cần hai kết quả cùng điều kiện.')}</p>
          </div>
        ) : (
          <svg
            viewBox="0 0 600 192"
            data-testid="traces"
            role="img"
            aria-label={options.get(choice)}
          >
            {[28, 63, 98, 133, 168].map((y) => (
              <path key={y} d={'M20 ' + y + 'h560'} stroke="#d6e4e3" />
            ))}
            <polyline
              points={coords.map((p) => p.join(',')).join(' ')}
              stroke="#00736b"
              strokeWidth={3}
              fill="none"
            />
            {coords.map(([x, y], i) => (
              <circle cx={x} cy={y} key={i} r={6} fill="white" stroke="#00736b" strokeWidth={3} />
            ))}
          </svg>
        )}
        <dl className="record-summary">
          {series.map((p) => (
            <div key={p.session.id}>
              <dt>{resultDate(p.session.createdAt, lang)}</dt>
              <dd>{p.label}</dd>
            </div>
          ))}
        </dl>
      </article>
    </div>
  );
}
