import { measured, reviewable } from './capture/measurement';
import { useState, useEffect, useRef } from 'react';
import { Check, Download, ExternalLink, Share2, FileText, ListFilter } from 'lucide-react';
import { testInfo, readingFor } from '../src/clinic/copy';
import { worstFlag } from '../src/clinic/rules';
import {
  resultDate,
  metricText,
  metricLabel,
  resultMetricLabel,
  hasMetricValue,
} from '../src/clinic/reportValues';
import { Findings, GoBack, Modal, tr } from '../web/ui';
import type { Result } from './records';
import { useClinic } from './context';
import { retryCopy } from './capture/copy';
import { PatientIdentifiers } from './Patients';
import {
  analysisRateText,
  displayGapText,
  fpsText,
  eyeName,
  unitName,
  resultUnits,
} from './strings';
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
    entries.some((entry) => !reviewable(entry) || (entry.testId === 'npc' && entry.npcCm === null))
  )
    return (
      <p role="status" data-testid="export-blocked">
        {tx(
          'Complete the recording and any required ruler reading before export.',
          'Hoàn tất lượt ghi và bổ sung số đo thước nếu cần trước khi xuất PDF.',
        )}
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
        (entries[0].trial
          ? 'vestibular-trial-' + entries[0].id.slice(-8) + '-'
          : 'vestibular-browser-preview-') +
          lang +
          '.pdf',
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
  const verified = reviewable(entry);
  if (!verified)
    return (
      <section className="stack" data-testid="legacy-result">
        <h2>{testInfo(lang, entry.testId).title}</h2>
        <small>{resultDate(entry.createdAt, lang)}</small>
        {entry.capture?.invalidReason && <p role="alert">{retryCopy(lang, entry)}</p>}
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
  const units = resultUnits(lang, entry.rows);
  const missing = entry.rows.some((row) => !hasMetricValue(row));
  const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2));
  return (
    <div className="stack" data-testid="lab-result">
      <div className="line">
        <h2>{testInfo(lang, entry.testId).title}</h2>
        <small>{resultDate(entry.createdAt, lang)}</small>
      </div>
      <div className="result-facts" data-testid="result-facts">
        <strong>{eyeName(lang, entry.mode)}</strong>
        <span>
          {entry.mapping === 'checked'
            ? tx('Checked screen mapping', 'Đã kiểm tra ánh xạ màn hình')
            : tx('Relative positions only', 'Chỉ vị trí tương đối')}
        </span>
        {units.length > 0 && (
          <span>
            {tx('Units', 'Đơn vị')} · {units}
          </span>
        )}
      </div>
      <p className="result-limit" data-testid="rate-result">
        {entry.trial ? (
          <>
            <strong>
              {tx('Trial', 'Thử nghiệm')} · {fpsText(evidence.received)} FPS ·{' '}
              {analysisRateText(entry.analysedFrames, entry.durationMs)}{' '}
              {tx('analysed/s', 'hình phân tích/s')} · {entry.id.slice(-8)}
            </strong>
            <br />
            {tx(
              'Source timing unverified. No diagnosis.',
              'Chưa xác minh tốc độ nguồn. Không dùng để chẩn đoán.',
            )}
          </>
        ) : (
          tx(
            'Frame checks passed. Technical data only.',
            'Đạt kiểm tra khung hình. Chỉ dùng số liệu kỹ thuật.',
          )
        )}
      </p>
      {entry.capture?.invalidReason && (
        <p role="status" className="notice">
          {retryCopy(lang, entry)}
        </p>
      )}
      {entry.testId === 'npc' && entry.npcCm === null ? (
        <p className="notice" role="status">
          {tx(
            'Waiting for a ruler reading. The camera cannot measure this distance.',
            'Cần nhập số đo từ thước. Camera không đo khoảng cách này.',
          )}
        </p>
      ) : entry.testId === 'npc' && entry.npcCm !== null && !entry.rows.some(hasMetricValue) ? (
        <strong>
          {tx('Ruler reading ', 'Số đo từ thước ')}
          {entry.npcCm.toFixed(1)} cm
        </strong>
      ) : !entry.capture?.invalidReason && !entry.rows.some(hasMetricValue) ? (
        <p className="notice" role="status">
          {tx(
            'No response met the calculation criteria. Check the directions and repeat the test.',
            'Không có đáp ứng đủ điều kiện tính toán. Kiểm tra hướng dẫn và thực hiện lại.',
          )}
        </p>
      ) : (
        missing && (
          <p className="notice" role="status">
            {tx(
              'Some responses did not meet the calculation criteria. Missing values are left unmeasured.',
              'Một số đáp ứng chưa đủ điều kiện tính. Chỉ số thiếu sẽ để ở trạng thái chưa đo.',
            )}
          </p>
        )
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
              String(entry.proof?.minimumInSecond ?? '—'),
            ],
            [
              tx('Sensor cadence', 'Nhịp cảm biến'),
              fpsText(entry.proof?.sensorHz ?? null) + ' FPS',
            ],
            [tx('Calibration points', 'Điểm hiệu chỉnh'), String(entry.calibration?.points ?? '—')],
            [
              tx('Target of 120 received FPS', 'Mục tiêu 120 FPS thực nhận'),
              entry.trial
                ? tx('Unverified · experimental only', 'Chưa xác minh · Chỉ đo thử')
                : tx('Frame checks passed', 'Đạt kiểm tra khung hình'),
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
export function SavedReport({
  item,
  back,
  fromRecord,
}: {
  item: Result;
  back: () => void;
  fromRecord: boolean;
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const backLabel = fromRecord
    ? tx('Back to record', 'Về hồ sơ')
    : tx('Back to history', 'Về lịch sử');
  const [note, setNote] = useState(item.clinicianNote);
  const [all, setAll] = useState(false);
  const person = view.patients.find((p) => p.id === item.patientId && !p.deletedAt);
  if (item.patientId !== null && !person)
    return (
      <section className="narrow stack">
        <GoBack lang={lang} onClick={back} label={backLabel} />
        <p role="alert">{tx('Record unavailable.', 'Không thể mở hồ sơ này.')}</p>
      </section>
    );
  const battery = item.batteryId
    ? view.sessions
        .filter(
          (r) =>
            r.trial === item.trial &&
            r.batteryId === item.batteryId &&
            r.patientId === item.patientId &&
            r.ownerUid === item.ownerUid,
        )
        .reverse()
    : [];
  return (
    <section className="narrow stack">
      <GoBack lang={lang} onClick={back} label={backLabel} />
      <div className="report-person">
        <h1>{person?.name ?? tx('Anonymous', 'Ẩn danh')}</h1>
        {person && <PatientIdentifiers patient={person} />}
      </div>
      <article className="sheet stack">
        <TechnicalResult entry={item} />
      </article>
      <article className="sheet stack">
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
  const person = view.patients.find((p) => p.id === id && !p.deletedAt);
  const list = view.sessions.filter((r) => r.patientId === id && measured(r)).reverse();
  const [selecting, setSelecting] = useState(false);
  const options = new Map<
    string,
    { test: string; metric: string; details: string; count: number }
  >();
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
        const details = [
          unitName(lang, row.unit),
          eyeName(lang, r.mode),
          r.mapping === 'checked'
            ? tx('Checked mapping', 'Ánh xạ đã kiểm tra')
            : tx('Relative position', 'Vị trí tương đối'),
          r.normGroup === 'older-adult' ? tx('Older adult', 'Cao tuổi') : tx('Adult', 'Người lớn'),
        ]
          .filter(Boolean)
          .join(' · ');
        options.set(key, {
          test: testInfo(lang, r.testId).title,
          metric:
            row.source === 'relative' && r.mapping === 'relative'
              ? metricLabel(lang, row)
              : resultMetricLabel(lang, row),
          details,
          count: (options.get(key)?.count ?? 0) + 1,
        });
        return {
          key,
          time: Date.parse(r.createdAt),
          session: r,
          value: Number(row.value),
          label: metricText(lang, row),
        };
      }),
  );
  const choices = [...options.entries()].sort(([, a], [, b]) => b.count - a.count);
  const [choice, pick] = useState(() => choices[0]?.[0] ?? '');
  const current = options.get(choice);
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
      {person && (
        <div className="editing-name">
          {person.name}
          <PatientIdentifiers patient={person} />
        </div>
      )}
      <article className="sheet stack">
        {current && (
          <div className="trend-heading">
            <div className="trend-label">
              <small>{current.test}</small>
              <h2>{current.metric}</h2>
              <p>{current.details}</p>
            </div>
            {options.size > 1 && (
              <button
                className="secondary"
                aria-haspopup="dialog"
                data-testid="trend-series"
                onClick={() => setSelecting(true)}
              >
                <ListFilter aria-hidden="true" />
                {tx('Change series', 'Đổi chỉ số')}
              </button>
            )}
          </div>
        )}
        {selecting && (
          <Modal
            lang={lang}
            title={tx('Choose results to compare', 'Chọn kết quả so sánh')}
            close={() => setSelecting(false)}
          >
            <p>
              {tx(
                'Only matching tests, units, methods, eyes and reference groups are compared.',
                'Chỉ so cùng bài, đơn vị, phương pháp, bên mắt và nhóm tham chiếu.',
              )}
            </p>
            <div className="entry-list series-list">
              {choices.map(([key, option]) => (
                <button
                  type="button"
                  key={key}
                  className="entry"
                  data-testid="series-option"
                  aria-pressed={choice === key}
                  onClick={() => {
                    pick(key);
                    setSelecting(false);
                  }}
                >
                  <span>
                    <small>
                      {option.test} · {option.count}{' '}
                      {tx(option.count === 1 ? 'session' : 'sessions', 'lượt')}
                    </small>
                    <strong>{option.metric}</strong>
                    <small>{option.details}</small>
                  </span>
                  {choice === key && <Check aria-hidden="true" />}
                </button>
              ))}
            </div>
          </Modal>
        )}
        {series.length < 2 ? (
          <div className="empty">
            <FileText />
            <p>{tx('Two comparable results are needed.', 'Cần hai kết quả cùng điều kiện.')}</p>
          </div>
        ) : (
          <div className="trend-plot">
            <div className="trend-scale" aria-hidden="true">
              <span>{hi}</span>
              {hi !== lo && <span>{lo}</span>}
            </div>
            <svg
              viewBox="0 0 600 192"
              data-testid="traces"
              role="img"
              aria-label={current && [current.test, current.metric, current.details].join(', ')}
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
          </div>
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
