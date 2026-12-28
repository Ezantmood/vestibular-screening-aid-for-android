import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Layers3,
  List,
  ChevronDown,
  LockKeyhole,
  CameraOff,
  ShieldCheck,
  X,
} from 'lucide-react';
import { colours, plotTrace, testArt, testCaption, tracePath } from '../src/clinic/design';
import {
  BATTERY,
  type ClinicTestId,
  type Lang,
  type ExamSession,
  type Flag,
} from '../src/clinic/types';
import { flagLabel, testInfo, t } from '../src/clinic/copy';
import {
  hasMetricValue,
  metricText,
  resultMetricLabel,
  traceAxes,
} from '../src/clinic/reportValues';
import type { DisplaySample } from '../src/clinic/assessment';

export const tr = (lang: Lang) => (en: string, vi: string) => (lang === 'vi' ? vi : en);

export function Mark({ lang, reset }: { lang: Lang; reset?: () => void }) {
  const brand = (
    <>
      <img src="/symbol.svg" alt="" width="42" height="42" />
      <span>
        Vestibular<small>Screening Aid</small>
      </span>
    </>
  );
  return reset ? (
    <button
      className="brand"
      onClick={reset}
      aria-label={tr(lang)('Vestibular Screening Aid home', 'Trang chính Vestibular Screening Aid')}
    >
      {brand}
    </button>
  ) : (
    <div className="brand">{brand}</div>
  );
}

export function TestGlyph({ id }: { id: ClinicTestId }) {
  const a = testArt[id];
  return (
    <span
      className="test-glyph"
      style={{ color: a.ink, backgroundColor: a.wash }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 80 48"
        fill="none"
        stroke="currentColor"
        strokeWidth={id === 'okn' ? 6 : 3.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={a.line} />
        {a.dotted && <path d={a.dotted} strokeDasharray="2 7" />}
        {id !== 'okn' && (
          <circle
            cx={a.dot[0]}
            cy={a.dot[1]}
            r={6.7}
            fill="currentColor"
            stroke={a.wash}
            strokeWidth="2.3"
          />
        )}
      </svg>
    </span>
  );
}

export function Modal({
  title,
  lang,
  close,
  children,
}: {
  title: string;
  lang: Lang;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const prev = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (prev instanceof HTMLElement) prev.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-body">
        <div className="line">
          <h2 id={id}>{title}</h2>
          <button className="icon-button" aria-label={tr(lang)('Close', 'Đóng')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function GoBack({
  lang,
  onClick,
  label,
}: {
  lang: Lang;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button className="back plain" onClick={onClick}>
      <ArrowLeft />
      {label ?? tr(lang)('All tests', 'Tất cả bài')}
    </button>
  );
}

// The menu unmounts during a test. Keep its disclosure and return target in the owning session.
export function useTestMenu() {
  const [expanded, setExpanded] = useState(false);
  const returnTo = useRef<string | null>(null);
  const restoreFocus = useCallback(() => {
    const target = returnTo.current && document.getElementById(returnTo.current);
    returnTo.current = null;
    if (!target) return false;
    target.focus();
    return document.activeElement === target;
  }, []);
  return {
    expanded,
    toggle: () => setExpanded((open) => !open),
    remember: (button: HTMLButtonElement) => {
      returnTo.current = button.id;
    },
    reset: () => {
      returnTo.current = null;
      setExpanded(false);
    },
    restoreFocus,
  };
}

export function CameraLimit({ lang }: { lang: Lang }) {
  const tx = tr(lang);
  return (
    <p className="menu-note locked">
      <LockKeyhole aria-hidden="true" />
      <span>
        <strong>
          {tx('Eye alignment and technical checks only.', 'Chỉ căn mắt và kiểm tra kỹ thuật.')}
        </strong>{' '}
        {tx(
          'Measurement locked. The camera has not been verified at 120 FPS.',
          'Chưa thể đo vì chưa xác minh đủ 120 FPS gốc.',
        )}
      </span>
    </p>
  );
}

export function TestMenu({
  lang,
  start,
  profile,
  menu,
  done,
  simulation = true,
}: {
  lang: Lang;
  start: (list: ClinicTestId[]) => void;
  profile: ReactNode;
  menu: ReturnType<typeof useTestMenu>;
  done: ClinicTestId[];
  simulation?: boolean;
}) {
  const tx = tr(lang);
  const listId = useId();
  const npcHint = simulation
    ? tx('Separate test with a sample reading', 'Bài độc lập, dùng số đo mẫu')
    : tx('Separate test with a ruler reading', 'Bài độc lập, đo bằng thước');
  const tile = (id: ClinicTestId) => (
    <button
      key={id}
      className="test-tile"
      id={'pick-' + id}
      data-testid={'test-' + id}
      onClick={(event) => {
        menu.remember(event.currentTarget);
        start([id]);
      }}
    >
      <TestGlyph id={id} />
      <span className="test-info">
        <span>{testInfo(lang, id).title}</span>
        <small>{id === 'npc' ? npcHint : testCaption(lang, id)}</small>
      </span>
      {done.includes(id) && (
        <span className="complete">
          <Check aria-hidden="true" /> {tx('Completed', 'Đã xong')}
        </span>
      )}
      <ChevronRight className="tile-chevron" aria-hidden="true" />
    </button>
  );
  return (
    <section className="task-page">
      <div className="task-heading">
        <h1>{tx('Eye movement tests', 'Kiểm tra vận nhãn')}</h1>
        {profile}
      </div>
      {simulation ? (
        <p className="menu-note sample">
          <CameraOff aria-hidden="true" />
          <span>
            <strong>{tx('Simulation.', 'Mô phỏng.')}</strong>{' '}
            {tx('Sample signals only. No camera needed.', 'Dùng tín hiệu mẫu, không cần camera.')}
          </span>
        </p>
      ) : (
        <CameraLimit lang={lang} />
      )}
      <div className="task-panel choices">
        <button
          id="pick-set"
          data-testid="battery"
          className="start-set"
          onClick={(event) => {
            menu.remember(event.currentTarget);
            start([...BATTERY]);
          }}
        >
          <Layers3 aria-hidden="true" />
          <span>
            {simulation
              ? tx('Simulate all 6 tests', 'Mô phỏng bộ 6 bài')
              : tx('Prepare all 6 tests', 'Chuẩn bị bộ 6 bài')}
          </span>
          <small>{tx('10 s per test', '10 giây mỗi bài')}</small>
          <ArrowRight aria-hidden="true" />
        </button>
        <button
          type="button"
          className="individual-toggle"
          data-testid="individual"
          aria-expanded={menu.expanded}
          aria-controls={listId}
          onClick={menu.toggle}
        >
          <List aria-hidden="true" />
          <span>{tx('Choose a single test', 'Chọn từng bài')}</span>
          <ChevronDown aria-hidden="true" />
        </button>
        <div className="individual-tests" id={listId} hidden={!menu.expanded}>
          {BATTERY.map(tile)}
        </div>
        {tile('npc')}
      </div>
    </section>
  );
}

export function Details({
  lang,
  id,
  number,
  start,
  back,
  children,
  simulation = true,
}: {
  lang: Lang;
  id: ClinicTestId;
  number?: string;
  start: () => void;
  back: () => void;
  children?: ReactNode;
  simulation?: boolean;
}) {
  const tx = tr(lang);
  const info = testInfo(lang, id);
  if (!simulation)
    return (
      <>
        <GoBack lang={lang} onClick={back} label={tx('Back', 'Quay lại')} />
        <section className="camera-setup">
          {number && <small>{tx('Test ', 'Bài ') + number}</small>}
          <h1>{info.title}</h1>
          <p>{info.look}</p>
          {children}
          <button data-testid="start" onClick={start} aria-describedby="camera-consent">
            {tx('Confirm consent and open camera', 'Xác nhận và mở camera')}
            <ArrowRight />
          </button>
          <details>
            <summary>{tx('How the 10-second test works', 'Hướng dẫn bài đo 10 giây')}</summary>
            <p>{info.steps}</p>
            <p>
              {tx(
                'Stopping discards the unfinished recording.',
                'Khi dừng, lượt ghi dở sẽ bị xóa.',
              )}
            </p>
          </details>
        </section>
      </>
    );
  const npc = id === 'npc';
  return (
    <>
      <GoBack lang={lang} onClick={back} label={tx('Back', 'Quay lại')} />
      <section className="prep page-content">
        <div className="prep-art">
          <span className="overline">
            <Clock3 />
            {tx('10 seconds', '10 giây')}
          </span>
          <TestGlyph id={id} />
          <strong>{testCaption(lang, id)}</strong>
        </div>
        <div className="prep-main">
          <span className="overline">
            {number ? tx('Test ', 'Bài ') + number : tx('Before you start', 'Trước khi bắt đầu')}
          </span>
          <h1>{info.title}</h1>
          <p>
            {npc
              ? tx(
                  'The animation shows when a target would move closer and away. Use the example ruler reading after the timer ends.',
                  'Mô phỏng cho biết lúc đưa vật lại gần và ra xa. Nhập số đo thước mẫu sau khi hết giờ.',
                )
              : info.steps}
          </p>
          <p className="advice">
            {npc
              ? tx('No equipment or real measurement is needed.', 'Không cần dụng cụ hoặc đo thật.')
              : info.look}
          </p>
          {children}
          <button data-testid="start" onClick={start}>
            {tx('Start simulation', 'Bắt đầu mô phỏng')}
            <ArrowRight />
          </button>
          <small>
            {tx(
              'Sample data only. Pause or stop at any time.',
              'Chỉ dùng dữ liệu mẫu. Có thể dừng bất kỳ lúc nào.',
            )}
          </small>
        </div>
      </section>
    </>
  );
}

export type ChartSession = Pick<
  ExamSession,
  'testId' | 'trace' | 'durationMs' | 'rows' | 'signal' | 'quality'
> & { display?: DisplaySample[]; capture?: { invalidReason?: string } };

export function chartData(session: ChartSession, axis: 'x' | 'y') {
  const duration = session.durationMs ?? 10000;
  const isTarget = session.display?.length && session.testId !== 'okn' && session.testId !== 'npc';
  const traces = [
    ...(isTarget ? [{ eyeSide: 'target' as const, points: session.display! }] : []),
    ...session.trace,
  ].filter((eye) => eye.points.some((p) => p[axis] !== null));
  const values = traces.flatMap((eye) => eye.points.flatMap((p) => p[axis] ?? []));
  const min = Math.min(0, ...values),
    max = Math.max(1, ...values);
  return traces.map(({ eyeSide, points }) => ({
    eyeSide,
    colour: colours[eyeSide],
    parts: plotTrace(points, axis, duration, min, max),
  }));
}

export function seriesName(lang: Lang, side: 'target' | 'left' | 'right') {
  return side === 'target'
    ? tr(lang)('Target', 'Mục tiêu')
    : side === 'left'
      ? tr(lang)('Left eye', 'Mắt trái')
      : tr(lang)('Right eye', 'Mắt phải');
}

export function Chart({ session, lang }: { session: ChartSession; lang: Lang }) {
  const tx = tr(lang);
  const duration = (session.durationMs ?? 10000) / 1000;
  const gap = session.quality === 'POOR_DATA';
  return (
    <>
      {traceAxes(session.testId).map((axis) => {
        const parts = chartData(session, axis);
        const label =
          axis === 'x'
            ? tx('Horizontal position', 'Vị trí ngang')
            : tx('Vertical position', 'Vị trí dọc');
        return (
          <figure className="chart" key={axis}>
            <figcaption>
              <strong>{label}</strong>
              <div className="legend">
                {parts.map(({ eyeSide }) => (
                  <span key={eyeSide} className={eyeSide}>
                    {seriesName(lang, eyeSide)}
                  </span>
                ))}
              </div>
            </figcaption>
            <svg
              className="chart-plot"
              role="img"
              aria-label={
                label +
                ' ' +
                duration +
                ' s. ' +
                (gap
                  ? tx('Gaps indicate missing data.', 'Khoảng trống là dữ liệu bị thiếu.')
                  : '') +
                parts.map((p) => seriesName(lang, p.eyeSide)).join(', ')
              }
              viewBox="0 0 600 178"
              preserveAspectRatio="none"
            >
              {[0, 1, 2, 3, 4].map((k) => (
                <path key={k} d={'M0 ' + (1 + k * 44) + 'h600'} stroke="#D8E5E5" />
              ))}
              {[0, 1, 2, 3, 4, 5].map((k) => (
                <path key={k} d={'M' + k * 120 + ' 0v178'} stroke="#E5EEEE" strokeDasharray="4 6" />
              ))}
              {parts.map(({ eyeSide, colour, parts }) => (
                <path
                  key={eyeSide}
                  d={tracePath(parts, 600, 178)}
                  fill="none"
                  stroke={colour}
                  strokeWidth={eyeSide === 'target' ? 1.6 : 2.6}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray={
                    eyeSide === 'target' ? '2 5' : eyeSide === 'right' ? '7 5' : undefined
                  }
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
            <div className="ticks">
              {[0, 1, 2, 3, 4, 5].map((k) => (
                <small key={k}>{+((k * duration) / 5).toFixed(1)} s</small>
              ))}
            </div>
          </figure>
        );
      })}
    </>
  );
}

export function qualityName(lang: Lang, s: ChartSession) {
  const tx = tr(lang);
  if (s.quality === 'INVALID' && s.capture?.invalidReason)
    return tx('Recording unsuitable', 'Lượt ghi không đạt');
  if (s.quality === 'INVALID') return tx('Insufficient signal', 'Không đủ tín hiệu');
  if (s.quality === 'POOR_DATA') return tx('Limited signal', 'Tín hiệu hạn chế');
  if (s.quality === 'RECORDED') return tx('Signal recorded', 'Đã ghi tín hiệu');
  return tx('Complete signal', 'Đủ tín hiệu');
}

export function Band({ lang, flag }: { lang: Lang; flag: Flag }) {
  return flag === 'unscored' ? null : (
    <small className={'band ' + flag}>{flagLabel(lang, flag)}</small>
  );
}

export function Findings({ lang, session }: { lang: Lang; session: ChartSession }) {
  const tx = tr(lang);
  const missing = session.quality === 'INVALID';
  return (
    <>
      <div
        className={
          'interpret ' + (missing ? 'loss' : session.quality === 'POOR_DATA' ? 'limited' : '')
        }
        role="status"
      >
        <strong>{qualityName(lang, session)}</strong>
        {session.signal && (
          <span>
            {(session.signal.observedMs / 1000).toFixed(1)}{' '}
            {session.capture
              ? tx('s of eye tracking', 'giây theo dõi mắt')
              : tx('s of usable signal', 'giây tín hiệu dùng được')}
          </span>
        )}
      </div>
      {missing && !session.capture?.invalidReason && (
        <p>
          {tx(
            'There is too little eye data to calculate the metrics. Retry the test with a complete signal.',
            'Thiếu dữ liệu mắt để tính chỉ số. Hãy làm lại với tín hiệu đầy đủ.',
          )}
        </p>
      )}
      {session.quality === 'POOR_DATA' && (
        <p>
          {tx(
            'Only supported intervals are analysed. Gaps are left blank.',
            'Chỉ phân tích đoạn có đủ dữ liệu. Khoảng mất tín hiệu được để trống.',
          )}
        </p>
      )}
      {session.rows.length > 0 && (
        <dl className="metrics">
          {session.rows.map((row) => (
            <div key={row.id}>
              <dt>{resultMetricLabel(lang, row)}</dt>
              <dd>
                <strong data-metric={row.id}>{metricText(lang, row)}</strong>
                {hasMetricValue(row) && <Band lang={lang} flag={row.flag} />}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {!missing && <Chart session={session} lang={lang} />}
      {session.rows.some((row) => row.flag !== 'unscored') && (
        <p className="footnote">
          <ShieldCheck />
          {t(lang, 'normLegend')}
        </p>
      )}
    </>
  );
}
