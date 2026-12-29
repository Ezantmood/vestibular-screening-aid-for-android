import { measured, reviewable } from './capture/measurement';
import { useState, useEffect, useRef, useEffectEvent } from 'react';
import { Check, Download, Eye, ExternalLink, Share2, FileText, ListFilter } from 'lucide-react';
import type { Lang } from '../src/clinic/types';
import { testInfo, readingFor } from '../src/clinic/copy';
import { worstFlag } from '../src/clinic/rules';
import {
  resultDate,
  metricText,
  metricLabel,
  resultMetricLabel,
  hasMetricValue,
} from '../src/clinic/reportValues';
import { dialogTrigger, Findings, GoBack, Modal, tr } from '../web/ui';
import type { Result } from './records';
import { useClinic } from './context';
import { retryCopy } from './capture/copy';
import { PatientIdentifiers } from './Patients';
import {
  recordedAt,
  analysisRateText,
  displayGapText,
  fpsText,
  eyeName,
  unitName,
  resultUnits,
} from './strings';
import { playConfirmation } from './services';

// Only render a PDF from the current authorised, saved chart. The subsequent
// audit write rechecks the account, access and revision after PDF generation.
function LabExport({
  entries,
  autoDownload,
  onPreparing,
}: {
  entries: Result[];
  autoDownload: boolean;
  onPreparing: (value: boolean) => void;
}) {
  const { view, lang, busy, notify, commit } = useClinic(),
    tx = tr(lang);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [file, setFile] = useState<{ file: File; url: string } | null>(null);
  const active = useRef(true);
  const inFlight = useRef(false);
  const started = useRef(false);
  const allowed =
    entries.length > 0 &&
    entries.every(
      (entry) =>
        view.sessions.includes(entry) &&
        reviewable(entry) &&
        (entry.testId !== 'npc' || entry.npcCm !== null),
    );
  const cancelPreparing = useEffectEvent(() => {
    if (inFlight.current) onPreparing(false);
  });
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      cancelPreparing();
    };
  }, []);
  useEffect(
    () => () => {
      if (file) URL.revokeObjectURL(file.url);
    },
    [file],
  );
  async function onGet(afterSave = false) {
    if (busy || inFlight.current || !allowed) return;
    inFlight.current = true;
    setMaking(true);
    setFailed(false);
    setFile(null);
    onPreparing(true);
    try {
      const { clinicalPdf } = await import('./print');
      if (!active.current) return;
      const blob = await clinicalPdf(entries, view);
      if (!active.current) return;
      const stamp = new Date(entries[0].createdAt).toISOString().slice(0, 19).replace(/:/g, '-');
      const pdf = new File(
        [blob],
        (entries[0].trial ? 'vestibular-trial-' : 'vestibular-browser-preview-') +
          stamp +
          'Z-' +
          lang +
          '.pdf',
        { type: 'application/pdf' },
      );
      const ok = await commit({
        type: 'export',
        test: entries.map((r) => r.testId).join('/'),
        patientId: entries[0].patientId,
      });
      if (!active.current) return;
      if (!ok) {
        setFailed(true);
        return;
      }
      const url = URL.createObjectURL(pdf);
      setFile({ file: pdf, url });
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = pdf.name;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
      }
      if (!afterSave && view.settings.confirmationSound) playConfirmation();
    } catch {
      if (active.current) setFailed(true);
    } finally {
      inFlight.current = false;
      if (active.current) {
        setMaking(false);
        onPreparing(false);
      }
    }
  }
  const start = useEffectEvent(() => {
    void onGet(true);
  });
  useEffect(() => {
    if (autoDownload && allowed && !busy && !started.current) {
      started.current = true;
      start();
    }
  }, [autoDownload, allowed, busy]);
  if (!allowed)
    return (
      <p role="status" data-testid="export-blocked">
        {tx('This recording is not available for export.', 'Không thể xuất PDF cho lượt ghi này.')}
      </p>
    );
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
      {failed && (
        <p className="notice" role="alert" data-testid="pdf-failed">
          {tx(
            'The result is saved. The PDF could not be prepared. Try downloading again.',
            'Đã lưu kết quả. Chưa tạo được PDF. Hãy thử tải lại.',
          )}
        </p>
      )}
      <div className="action-line">
        <button
          data-testid="export"
          disabled={busy || making}
          aria-busy={making}
          onClick={() => void onGet()}
        >
          <Download />
          {making
            ? tx('Preparing PDF…', 'Đang tạo PDF…')
            : failed
              ? tx('Retry download', 'Thử tải lại')
              : tx('Download PDF', 'Tải PDF')}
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
          'The PDF includes notes and stays on this device after sign-out.',
          'PDF có ghi chú và vẫn ở trên máy sau khi đăng xuất.',
        )}
      </small>
    </div>
  );
}

function ResultDetails({ entry }: { entry: Result }) {
  const { lang } = useClinic(),
    tx = tr(lang);
  const evidence = entry.evidence;
  const verified = reviewable(entry);
  if (!verified)
    return (
      <div className="stack diagnostics">
        <p>
          {tx(
            'Previous recording. Timing was not verified. Notes only.',
            'Lượt cũ chưa xác minh thời gian. Chỉ xem ghi chú.',
          )}
        </p>
        <dl className="record-summary">
          <div>
            <dt>{tx('Observed rate', 'Tốc độ quan sát')}</dt>
            <dd>{fpsText(evidence.received)} FPS</dd>
          </div>
          <div>
            <dt>{tx('Analysed frames', 'Khung đã phân tích')}</dt>
            <dd>{entry.analysedFrames}</dd>
          </div>
        </dl>
      </div>
    );
  const worst = worstFlag(entry.rows.map((r) => r.flag));
  const units = resultUnits(lang, entry.rows);
  const missing = entry.rows.some((row) => !hasMetricValue(row));
  const fmt = (n: number | null) => (n === null ? '—' : n.toFixed(2));
  return (
    <div className="stack result-details">
      <small>{recordedAt(entry.createdAt, lang)}</small>
      <div className="result-facts" data-testid="result-facts">
        <strong>{eyeName(lang, entry.mode)}</strong>
        <span>
          {entry.mapping === 'checked'
            ? tx('Checked screen mapping', 'Đã kiểm tra ánh xạ màn hình')
            : tx('Relative trial', 'Đo thử tương đối')}
        </span>
        {units.length > 0 && (
          <span>
            {tx('Units', 'Đơn vị')} | {units}
          </span>
        )}
      </div>
      <p className="result-limit" data-testid="rate-result">
        {entry.trial ? (
          <>
            <strong>
              {tx('Trial', 'Thử nghiệm')} | {fpsText(evidence.received)} FPS |{' '}
              {analysisRateText(entry.analysedFrames, entry.durationMs)}{' '}
              {tx('analysed/s', 'hình phân tích/s')}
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
      <section className="diagnostics">
        <h3>{tx('Recording details', 'Thông tin bản ghi')}</h3>
        <dl className="record-summary">
          {[
            [
              tx('Requested | configured | received FPS', 'FPS yêu cầu | cấu hình | thực nhận'),
              [evidence.requested, fpsText(evidence.configured), fpsText(evidence.received)].join(
                ' | ',
              ),
            ],
            [
              tx('Frames | repeats | intervals over 12.5 ms', 'Khung | lặp | khoảng trên 12,5 ms'),
              [evidence.frames, evidence.duplicates, evidence.gaps].join(' | '),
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
                    tx('Tracking latency, median | p95', 'Độ trễ theo dõi, trung vị | p95'),
                    fmt(entry.capture.medianLatencyMs) +
                      ' | ' +
                      fmt(entry.capture.p95LatencyMs) +
                      ' ms',
                  ],
                  [
                    tx(
                      'Frames without analysis | repeated images',
                      'Khung chưa phân tích | ảnh lặp',
                    ),
                    entry.capture.dropped + ' | ' + entry.capture.sameImages,
                  ],
                  [
                    tx(
                      'Drawn frames | longest display gap',
                      'Khung hiển thị | khoảng ngắt dài nhất',
                    ),
                    entry.capture.displayFrames +
                      ' | ' +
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
                ? tx('Unverified | experimental only', 'Chưa xác minh | Chỉ đo thử')
                : tx('Frame checks passed', 'Đạt kiểm tra khung hình'),
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
export function needsRetake(entry: Result) {
  return (
    entry.testId !== 'npc' &&
    (entry.quality === 'INVALID' ||
      !!entry.capture?.invalidReason ||
      !entry.rows.some(hasMetricValue))
  );
}

function outcome(lang: Lang, entry: Result, editingRuler: boolean) {
  const tx = tr(lang);
  if (!reviewable(entry))
    return {
      title: tx('Notes only', 'Chỉ xem ghi chú'),
      reason: tx(
        'The original recording was not verified. It is excluded from measurements, comparisons and new reports.',
        'Lượt cũ chưa được xác minh. Không dùng để đo, so sánh hoặc lập báo cáo mới.',
      ),
    };
  if (entry.testId === 'npc') {
    const awaiting = editingRuler || entry.npcCm === null;
    return {
      title: awaiting
        ? tx('Enter the ruler reading', 'Nhập số đo từ thước')
        : tx('Ruler reading', 'Số đo từ thước') + ' ' + entry.npcCm?.toFixed(1) + ' cm',
      reason: awaiting
        ? tx(
            'Enter 0 to 40 cm and select Apply. The camera cannot measure distance.',
            'Nhập từ 0 đến 40 cm rồi bấm Áp dụng. Camera không đo khoảng cách.',
          )
        : entry.quality === 'INVALID' || entry.capture?.invalidReason
          ? tx(
              'Only the manual reading is available. The camera signal was insufficient.',
              'Chỉ có số đo thủ công. Camera chưa ghi đủ tín hiệu mắt.',
            )
          : tx('Measured manually, without a score.', 'Số đo thủ công, không chấm điểm.'),
    };
  }
  if (needsRetake(entry)) {
    const reason = entry.capture?.invalidReason;
    return {
      title: tx('Not enough data to calculate a result', 'Chưa đủ dữ liệu để tính chỉ số'),
      reason: reason
        ? {
            fragmented: tx(
              'Eye tracking was interrupted. Check the lighting and try again.',
              'Tín hiệu mắt bị ngắt quãng. Kiểm tra ánh sáng rồi thử lại.',
            ),
            signal: tx(
              'The camera could not track the selected eye reliably. Check the lighting and keep your head still.',
              'Camera chưa theo dõi rõ mắt đã chọn. Kiểm tra ánh sáng và giữ đầu yên khi thử lại.',
            ),
            interruption: tx(
              'Camera tracking paused. Close other apps and retry.',
              'Theo dõi mắt bị gián đoạn. Đóng bớt ứng dụng rồi thử lại.',
            ),
            slow: tx(
              'The device could not process the video fast enough. Close other apps and retry.',
              'Thiết bị xử lý hình ảnh quá chậm. Đóng bớt ứng dụng rồi thử lại.',
            ),
            display: tx(
              'The target was interrupted. Retry without changing tabs.',
              'Hiển thị mục tiêu bị gián đoạn. Thử lại và giữ nguyên thẻ này.',
            ),
            clock: tx(
              'The camera and target were out of sync. Check the camera and retry.',
              'Camera và mục tiêu không đồng bộ. Kiểm tra camera rồi thử lại.',
            ),
            calibration: tx(
              'The eye position could not be mapped. Repeat alignment and stay in position.',
              'Chưa xác định được vị trí mắt. Căn lại mắt rồi giữ nguyên tư thế.',
            ),
          }[reason]
        : tx(
            'No response met the calculation criteria. Check the instructions and try again.',
            'Chưa ghi được phản ứng đủ để tính chỉ số. Xem lại hướng dẫn rồi thử lại.',
          ),
    };
  }
  const partial = entry.quality === 'POOR_DATA' || entry.rows.some((row) => !hasMetricValue(row));
  return {
    title: partial
      ? tx('Partial eye movement recorded', 'Đã ghi được một phần chuyển động mắt')
      : tx('Eye movement recorded', 'Đã ghi được chuyển động mắt'),
    reason: partial
      ? tx(
          'Only the usable portions are shown. You can repeat the test for a clearer recording.',
          'Chỉ dùng các đoạn đủ dữ liệu. Bạn có thể làm lại để ghi rõ hơn.',
        )
      : entry.trial
        ? tx(
            'This trial is unscored. Source timing was not verified.',
            'Lượt thử không chấm điểm. Chưa xác minh được tốc độ camera.',
          )
        : tx(
            'The recording passed the frame checks. For technical review only.',
            'Lượt ghi đạt kiểm tra khung hình. Chỉ dùng để xem xét kỹ thuật.',
          ),
  };
}

export function TechnicalResult({
  entry,
  saved = false,
  editingRuler = false,
}: {
  entry: Result;
  saved?: boolean;
  editingRuler?: boolean;
}) {
  const { lang } = useClinic();
  const tx = tr(lang);
  const [open, setOpen] = useState(false);
  const title = testInfo(lang, entry.testId).title;
  const available = reviewable(entry);
  const summary = outcome(lang, entry, editingRuler);
  return (
    <div className="result-overview" data-testid={available ? 'lab-result' : 'legacy-result'}>
      <div className="result-heading">
        <div>
          <h1>
            <Eye aria-hidden="true" />
            {title}
          </h1>
          {available && (
            <small>
              {eyeName(lang, entry.mode)}
              {entry.mapping === 'relative' && ' | ' + tx('Relative trial', 'Đo thử tương đối')}
            </small>
          )}
        </div>
        <button
          className="plain"
          data-testid="result-details"
          {...dialogTrigger}
          disabled={editingRuler}
          onClick={() => setOpen(true)}
        >
          {tx('View details', 'Xem chi tiết')}
        </button>
      </div>
      {saved && <small className="result-time">{recordedAt(entry.createdAt, lang)}</small>}
      <div className="result-outcome" role="status">
        <h2>{summary.title}</h2>
        <p>{summary.reason}</p>
      </div>
      {open && (
        <Modal title={title} lang={lang} close={() => setOpen(false)}>
          <ResultDetails entry={entry} />
        </Modal>
      )}
    </div>
  );
}

export function SavedReport({
  item,
  back,
  fromRecord,
  downloadIds,
}: {
  item: Result;
  back: () => void;
  fromRecord: boolean;
  downloadIds?: string[];
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const backLabel = fromRecord
    ? tx('Back to record', 'Về hồ sơ')
    : tx('Back to history', 'Về lịch sử');
  const [note, setNote] = useState(item.clinicianNote);
  const [all, setAll] = useState((downloadIds?.length ?? 0) > 1);
  const [autoDownload, setAutoDownload] = useState(!!downloadIds);
  const [preparing, setPreparing] = useState(false);
  const person = view.patients.find((p) => p.id === item.patientId && !p.deletedAt);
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
    : [item];
  // Match the exact selection and preserve the original order after a retake.
  const ordered = downloadIds
    ? downloadIds.flatMap((id) => battery.filter((r) => r.id === id))
    : battery;
  if (
    (item.patientId !== null && !person) ||
    (downloadIds &&
      (ordered.length !== downloadIds.length ||
        battery.length !== ordered.length ||
        ordered[0] !== item ||
        new Set(downloadIds).size !== ordered.length))
  )
    return (
      <section className="narrow stack">
        <GoBack lang={lang} onClick={back} label={backLabel} />
        <p role="alert">
          {tx(
            'Record unavailable. Reopen it from history.',
            'Không thể mở bản ghi. Hãy mở lại từ lịch sử.',
          )}
        </p>
      </section>
    );
  return (
    <section className="narrow stack report-view">
      <GoBack lang={lang} onClick={back} label={backLabel} />
      {person && (
        <div className="report-person">
          <strong>{person.name}</strong>
          <PatientIdentifiers patient={person} />
        </div>
      )}
      <article className="sheet stack result-card">
        {reviewable(item) && (
          <small className="result-scope">
            {item.trial
              ? tx('Trial | No clinical use', 'Đo thử | Không dùng để chẩn đoán')
              : tx(
                  'Technical review only | No clinical use',
                  'Kiểm tra kỹ thuật | Không dùng để chẩn đoán',
                )}
          </small>
        )}
        <TechnicalResult entry={item} saved />
        {note === item.clinicianNote && (
          <>
            {battery.length > 1 && (
              <label className="check">
                <input
                  type="checkbox"
                  data-testid="include-set"
                  checked={all}
                  disabled={busy || preparing || autoDownload}
                  onChange={(e) => setAll(e.target.checked)}
                />
                {tx('Include all completed tests', 'Xuất cả bộ đã đo')} ({battery.length})
              </label>
            )}
            <LabExport
              key={lang + String(all) + item.id + item.clinicianNote}
              entries={all ? ordered : [item]}
              autoDownload={autoDownload}
              onPreparing={(value) => {
                setAutoDownload(false);
                setPreparing(value);
              }}
            />
          </>
        )}
        <label className="result-note">
          {tx('Clinician note', 'Ghi chú chuyên viên')}
          <textarea
            data-testid="session-note"
            rows={2}
            maxLength={2000}
            disabled={busy || preparing || autoDownload}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {note !== item.clinicianNote && (
          <button
            data-testid="save-note"
            disabled={busy}
            onClick={() =>
              void commit({ type: 'note', id: item.id, note }, true).then((ok) => {
                if (ok) setNote(note.normalize('NFC').trim());
              })
            }
          >
            {tx('Save note', 'Lưu ghi chú')}
          </button>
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
          .join(' | ');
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
                {...dialogTrigger}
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
                      {option.test} | {option.count}{' '}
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
