import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  UserRound,
  AudioLines,
  TriangleAlert,
  CircleSlash,
  Info,
  CirclePause,
  Layers3,
  List,
  ChevronDown,
  Video,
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

// A pointer click in WebKit can leave focus on the body. Give the dialog
// a stable return target for pointer, touch and keyboard activation.
export const dialogTrigger = {
  'aria-haspopup': 'dialog',
  onClickCapture: (event: React.MouseEvent<HTMLButtonElement>) =>
    event.currentTarget.focus({ preventScroll: true }),
} as const;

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
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true });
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
  opensDialog,
}: {
  lang: Lang;
  onClick: () => void;
  label?: string;
  opensDialog?: boolean;
}) {
  return (
    <button className="back plain" onClick={onClick} {...(opensDialog && dialogTrigger)}>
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
          <Check aria-hidden="true" />{' '}
          {simulation ? tx('Played', 'Đã chạy') : tx('Completed', 'Đã xong')}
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
      {simulation && (
        <p className="menu-note sample">
          <CameraOff aria-hidden="true" />
          <span>
            <strong>{tx('Simulation.', 'Mô phỏng.')}</strong>{' '}
            {tx('Sample signals only. No camera needed.', 'Dùng tín hiệu mẫu, không cần camera.')}
          </span>
        </p>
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
              : tx('Start the 6-test set', 'Đo bộ 6 bài')}
          </span>
          <small>{tx('10 s per test', '10 giây mỗi bài')}</small>
          <ArrowRight aria-hidden="true" />
        </button>
        {simulation ? (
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
        ) : (
          <h2 className="single-heading">{tx('Individual tests', 'Bài lẻ')}</h2>
        )}
        <div className="individual-tests" id={listId} hidden={simulation && !menu.expanded}>
          {BATTERY.map(tile)}
        </div>
        {simulation && tile('npc')}
      </div>
      {!simulation && <div className="task-panel separate-test">{tile('npc')}</div>}
    </section>
  );
}

export function SamplePage({
  lang,
  id,
  number,
  profile,
  back,
  backToReport,
  children,
}: {
  lang: Lang;
  id: ClinicTestId;
  number?: string;
  profile: string;
  back: () => void;
  backToReport?: boolean;
  children: ReactNode;
}) {
  const tx = tr(lang);
  return (
    <section className="task-page sample-page">
      <div className="sample-nav">
        <GoBack
          lang={lang}
          onClick={back}
          label={backToReport ? tx('Back to report', 'Về báo cáo') : undefined}
        />
        <span className="mode">
          <CameraOff aria-hidden="true" />
          {tx('Simulation', 'Mô phỏng')}
        </span>
      </div>
      <div className="task-panel sample-sheet">
        <div className="sample-title">
          <TestGlyph id={id} />
          <div>
            <span className="overline">
              {number
                ? tx('Test ', 'Bài ') + number
                : id === 'npc'
                  ? tx('Separate test', 'Bài độc lập')
                  : tx('Single test', 'Bài lẻ')}
            </span>
            <h1>{testInfo(lang, id).title}</h1>
          </div>
        </div>
        <div className="sample-meta">
          <span data-testid="sample-name">
            <UserRound aria-hidden="true" />
            {tx('Sample profile', 'Hồ sơ mẫu')} <b>{profile}</b>
          </span>
          <span>
            <Clock3 aria-hidden="true" />
            {tx('10 seconds', '10 giây')}
          </span>
        </div>
        {children}
      </div>
    </section>
  );
}

function cameraInstructions(lang: Lang, id: ClinicTestId) {
  const tx = tr(lang);
  const instructions: Record<ClinicTestId, string> = {
    'smooth-pursuit': tx(
      'Keep your head still and follow the dot as it moves left and right for 10 seconds.',
      'Giữ đầu yên và nhìn theo chấm di chuyển ngang trong 10 giây.',
    ),
    'horizontal-saccades': tx(
      'Keep your head still for 10 seconds. Look at the dot as soon as it jumps left or right.',
      'Giữ đầu yên trong 10 giây. Nhìn ngay vào chấm mỗi khi nó nhảy sang trái hoặc phải.',
    ),
    'vertical-saccades': tx(
      'Keep your head still for 10 seconds. Look at the dot as soon as it jumps up or down.',
      'Giữ đầu yên trong 10 giây. Nhìn ngay vào chấm mỗi khi nó nhảy lên hoặc xuống.',
    ),
    'anti-saccade': tx(
      'Look at the centre and keep your head still. For 10 seconds, look to the opposite side each time the dot jumps. If it jumps right, look left.',
      'Nhìn vào giữa và giữ đầu yên. Trong 10 giây, mỗi khi chấm nhảy, hãy nhìn về phía đối diện. Nếu chấm sang phải, nhìn sang trái.',
    ),
    'gaze-nystagmus': tx(
      'Keep your head still for 10 seconds. Focus on the dot at each stop in the centre, left, right, top and bottom.',
      'Giữ đầu yên trong 10 giây. Nhìn vào chấm khi nó dừng lần lượt ở giữa, trái, phải, trên và dưới.',
    ),
    okn: tx(
      'Keep your head still and watch the stripes move left, then right, for 10 seconds.',
      'Giữ đầu yên và nhìn các vạch trôi sang trái rồi sang phải trong 10 giây.',
    ),
    npc: tx(
      'Have a ruler ready. For 10 seconds, watch a real target move towards the nose and slowly away. Measure the distance at the break and enter it afterwards.',
      'Chuẩn bị thước. Trong 10 giây, nhìn vật thật được đưa gần mũi rồi từ từ ra xa. Đo khoảng cách khi mất hội tụ và nhập số đo sau bài.',
    ),
  };
  return instructions[id];
}

export function Details({
  lang,
  id,
  number,
  start,
  back,
  children,
  simulation,
  profile,
  backToReport,
}: {
  lang: Lang;
  id: ClinicTestId;
  number?: string;
  start: () => void;
  back: () => void;
  children?: ReactNode;
} & (
  | { simulation: false; profile?: never; backToReport?: never }
  | { simulation?: true; profile: string; backToReport?: boolean }
)) {
  const tx = tr(lang);
  const info = testInfo(lang, id);
  if (simulation === false)
    return (
      <>
        <GoBack lang={lang} onClick={back} label={tx('Back', 'Quay lại')} />
        <section className="camera-setup sheet">
          <div className="setup-heading">
            <TestGlyph id={id} />
            <div>
              {number && <small>{tx('Test ', 'Bài ') + number}</small>}
              <h1>{info.title}</h1>
            </div>
          </div>
          <p data-testid="camera-instructions">{cameraInstructions(lang, id)}</p>
          {children}
          <button data-testid="start" onClick={start} aria-describedby="camera-consent">
            <Video aria-hidden="true" />
            {tx('Confirm consent and open camera', 'Xác nhận đồng ý và mở camera')}
          </button>
        </section>
      </>
    );
  return (
    <SamplePage {...{ lang, id, number, profile, back, backToReport }}>
      <div className="prep">
        <p>
          {id === 'npc'
            ? tx(
                'The timer indicates when the target approaches and recedes. Enter a sample ruler reading afterwards. No equipment needed.',
                'Màn hình sẽ báo lúc mục tiêu lại gần và ra xa. Khi hết giờ, nhập số đo thước mẫu. Không cần dụng cụ.',
              )
            : id === 'smooth-pursuit'
              ? tx(
                  'Keep your head still and follow the dot as it moves left and right.',
                  'Giữ đầu yên, nhìn theo chấm di chuyển qua lại theo chiều ngang.',
                )
              : id === 'anti-saccade'
                ? tx(
                    'Look at the centre. When the dot jumps right, look left, and vice versa.',
                    'Nhìn vào giữa màn hình. Khi chấm nhảy sang phải, nhìn sang trái và ngược lại.',
                  )
                : info.steps + ' ' + info.look}
        </p>
        {children}
        <div className="sample-start">
          <small>
            <CirclePause aria-hidden="true" />
            {tx('Stop if you feel uncomfortable.', 'Dừng nếu thấy khó chịu.')}
          </small>
          <button data-testid="start" onClick={start}>
            {tx('Start simulation', 'Bắt đầu mô phỏng')}
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>
    </SamplePage>
  );
}

export type ChartSession = Pick<
  ExamSession,
  'testId' | 'trace' | 'durationMs' | 'rows' | 'signal' | 'quality'
> & {
  display?: DisplaySample[];
  capture?: { invalidReason?: string };
  source?: 'simulation' | 'browser-camera';
};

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
  if (s.source === 'simulation') {
    if (s.quality === 'INVALID') return tx('No signal', 'Mất tín hiệu');
    if (s.quality === 'POOR_DATA') return tx('Interrupted signal', 'Tín hiệu gián đoạn');
    return tx('Complete signal', 'Tín hiệu đầy đủ');
  }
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

export function Findings({
  lang,
  session,
  children,
}: {
  lang: Lang;
  session: ChartSession;
  children?: ReactNode;
}) {
  const tx = tr(lang);
  const missing = session.quality === 'INVALID';
  const sample = session.source === 'simulation';
  const SignalIcon = missing
    ? CircleSlash
    : session.quality === 'POOR_DATA'
      ? TriangleAlert
      : AudioLines;
  return (
    <>
      <div
        className={
          'interpret ' + (missing ? 'loss' : session.quality === 'POOR_DATA' ? 'limited' : '')
        }
        role="status"
      >
        <strong>
          {sample && <SignalIcon aria-hidden="true" />}
          {qualityName(lang, session)}
        </strong>
        {session.signal && !(sample && missing) && (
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
          {sample
            ? tx(
                'No eye signal is available. Retry with a complete signal to see metrics and curves.',
                'Không có dữ liệu mắt để tính chỉ số hoặc vẽ đồ thị. Hãy chọn tín hiệu đầy đủ khi làm lại.',
              )
            : tx(
                'There is too little eye data to calculate the metrics. Retry the test with a complete signal.',
                'Thiếu dữ liệu mắt để tính chỉ số. Hãy làm lại với tín hiệu đầy đủ.',
              )}
        </p>
      )}
      {session.quality === 'POOR_DATA' && (
        <p>
          {sample && session.testId === 'npc'
            ? tx(
                'The interruption obscures the break. Break and recovery times are unavailable.',
                'Gián đoạn trùng lúc mất hội tụ. Không xác định được hai mốc thời gian.',
              )
            : tx(
                'Only supported intervals are analysed. Gaps are left blank.',
                'Chỉ phân tích đoạn có đủ dữ liệu. Khoảng mất tín hiệu được để trống.',
              )}
        </p>
      )}
      {children}
      {!missing && session.rows.length > 0 && (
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
      {!missing && session.rows.some((row) => hasMetricValue(row) && row.flag !== 'unscored') && (
        <p className="footnote">
          {sample ? <Info aria-hidden="true" /> : <ShieldCheck />}
          {sample
            ? tx(
                'The bands illustrate sample data only. Do not use them for clinical decisions.',
                'Ngưỡng màu chỉ minh họa trên dữ liệu mẫu. Không dùng để đánh giá sức khỏe.',
              )
            : t(lang, 'normLegend')}
        </p>
      )}
    </>
  );
}
