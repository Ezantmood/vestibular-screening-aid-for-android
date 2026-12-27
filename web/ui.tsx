import { useEffect, useId, useRef, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Layers3,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  colours,
  dialMarks,
  plotTrace,
  testArt,
  testCaption,
  tracePath,
} from '../src/clinic/design';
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

export function Iris() {
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const paint = (id: string) => 'url(#' + uid + id + ')';
  return (
    <svg className="iris" aria-hidden="true" viewBox="0 0 520 280" fill="none">
      <defs>
        <radialGradient id={uid + 'a'}>
          <stop stopColor="#05383d" />
          <stop offset=".39" stopColor="#083f43" />
          <stop offset=".53" stopColor="#56ceb3" />
          <stop offset=".78" stopColor="#38b7a4" />
          <stop offset=".94" stopColor="#0c766f" />
          <stop offset="1" stopColor="#052f34" />
        </radialGradient>
        <linearGradient id={uid + 'b'} x2="0" y2="1">
          <stop stopColor="#B3F6E9" stopOpacity=".33" />
          <stop offset="1" stopColor="#A0F6D9" stopOpacity=".03" />
        </linearGradient>
        <linearGradient id={uid + 'd'}>
          <stop stopColor="#5EDBC8" stopOpacity="0" />
          <stop offset=".45" stopColor="#8BF4CA" />
          <stop offset="1" stopColor="#8BF4CA" stopOpacity=".12" />
        </linearGradient>
        <pattern id={uid + 'grid'} width="25" height="25" patternUnits="userSpaceOnUse">
          <path d="M0 0H25M0 0V25" stroke="#AAF3E3" strokeOpacity=".13" />
        </pattern>
      </defs>
      <rect width={520} height={280} fill={paint('grid')} opacity=".6" />
      <g transform="translate(292,140)">
        {[111, 136, 168, 203].map((r, i) => (
          <circle
            key={r}
            r={r}
            stroke="#86D5C9"
            opacity={0.38 - i * 0.078}
            strokeDasharray={i === 1 ? '4 6' : undefined}
          />
        ))}
        <path
          d={dialMarks}
          transform="scale(1.38) translate(-100,-100)"
          stroke="#ABE9DC"
          opacity=".6"
        />
        <path
          d="M-142 0C-47 -99 46 -99 142 0C46 99 -47 99 -142 0Z"
          fill={paint('b')}
          stroke="#ADF0DA"
          strokeWidth="1.7"
        />
        <path
          d="M-119 -32Q-3 -152 119 -32M-103 44Q0 128 103 44"
          stroke="#7DCBBE"
          strokeWidth="1.1"
          opacity=".64"
        />
        <circle r="66" fill={paint('a')} stroke="#C7F7DE" strokeWidth="1.5" />
        {Array.from({ length: 132 }, (_, i) => (
          <path
            key={i}
            d={
              'M0 ' + (30 + ((7 * i) % 13)) + 'Q' + ((i % 7) - 3) + ' 48 0 ' + (56 + ((i * 7) % 9))
            }
            transform={'rotate(' + (i * 360) / 132 + ')'}
            stroke={i % 3 ? '#A9FFBF' : '#00322E'}
            strokeWidth={i % 2 ? 0.85 : 1.35}
            opacity={i % 3 ? 0.48 : 0.63}
          />
        ))}
        <circle r="35" stroke="#B8FFDB" strokeDasharray="1 3" strokeWidth="1" />
        <circle r="25" fill="#05353A" stroke="#8AE7D0" strokeWidth="1.4" />
        <circle cx={11} cy={-15} r={7} fill="#F1FFFA" />
        <circle cx={22} cy={-7} r={3} fill="#D7FCF1" />
        <path
          d="M-169 -62v-22h22M147 -84h22v22M-169 62v22h22M147 84h22V62"
          stroke="#90E6D5"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path d="M0 -136V-93M0 93V136M-196 0H-129M129 0H196" stroke="#92D7C9" />
        <circle cy={-118} r={4} fill="#FFDE8B" />
      </g>
      <path
        d="M0 141C58 141 57 93 86 93S113 178 151 178S188 149 208 149M378 129C426 129 425 184 461 184S480 102 520 102"
        stroke={paint('d')}
        strokeWidth="1.7"
      />
      <circle cx={86} cy={93} r={4} fill="#FFDC84" />
      <circle cx={461} cy={184} r={3} fill="#B4F6DA" />
    </svg>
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

export function TestMenu({
  lang,
  start,
  profile,
  done,
  simulation = true,
  guide,
}: {
  lang: Lang;
  start: (list: ClinicTestId[]) => void;
  profile: ReactNode;
  done: ClinicTestId[];
  simulation?: boolean;
  guide?: () => void;
}) {
  const tx = tr(lang);
  const tile = (id: ClinicTestId) => {
    const completed = done.includes(id);
    return (
      <button
        key={id}
        className={'test-tile ' + (id === 'npc' ? 'separate' : '')}
        data-testid={'test-' + id}
        onClick={() => start([id])}
      >
        <TestGlyph id={id} />
        <span className="test-info">
          <span>{testInfo(lang, id).title}</span>
          <small>{testCaption(lang, id)}</small>
        </span>
        {completed ? (
          <span className="complete" role="img" aria-label={tx('Completed', 'Đã xong')}>
            <Check />
          </span>
        ) : (
          <ChevronRight className="tile-chevron" />
        )}
      </button>
    );
  };
  return (
    <>
      <section className="hero">
        <Iris />
        <div className="hero-content">
          <span className="overline">
            <Layers3 />
            {simulation
              ? tx('Guided simulation', 'Mô phỏng có hướng dẫn')
              : tx('Camera workspace', 'Đo bằng camera')}
          </span>
          <h1>{tx('Eye movement tests', 'Kiểm tra vận nhãn')}</h1>
          <p>
            {simulation
              ? tx(
                  'Explore all six tests with sample eye signals. No camera is needed.',
                  'Khám phá sáu bài kiểm tra bằng tín hiệu mắt mẫu. Không cần mở camera.',
                )
              : tx(
                  'Review eye alignment before each recording.',
                  'Kiểm tra căn mắt trước mỗi lượt ghi.',
                )}
          </p>
          <div className="action-line">
            <button className="mint" data-testid="battery" onClick={() => start([...BATTERY])}>
              <Play fill="currentColor" strokeWidth="1.5" />
              {tx('Start six-test set', 'Bắt đầu bộ 6 bài')}
            </button>
            <span className="duration">
              <Clock3 />
              {tx('10 s per test', '10 giây mỗi bài')}
            </span>
          </div>
        </div>
      </section>
      <div className="section-heading">
        <h2>{tx('Individual tests', 'Chọn từng bài')}</h2>
        {profile}
      </div>
      <div className="test-grid">{BATTERY.map(tile)}</div>
      <div className="extra">
        <div>
          <h2>{tx('Separate protocol', 'Bài độc lập')}</h2>
          <p>{tx('NPC uses a manual ruler reading.', 'NPC sử dụng số đo bằng thước nhập tay.')}</p>
        </div>
        {tile('npc')}
      </div>
      {guide && (
        <button className="plain helper" onClick={guide}>
          <CircleHelp />
          {tx('How to review this simulation', 'Cách đánh giá bản mô phỏng')}
          <ArrowRight />
        </button>
      )}
    </>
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
          <button data-testid="start" onClick={start}>
            {tx('Open camera', 'Mở camera')}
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
