import { useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ClipboardList, RotateCcw } from 'lucide-react';
import { testInfo } from '../src/clinic/copy';
import { parseNpcCm } from '../src/clinic/protocols';
import { simulateTrial, type SimulationResult } from '../src/clinic/simulation';
import type { Lang, ClinicTestId } from '../src/clinic/types';
import { Findings, SamplePage, qualityName, tr } from './ui';
import { ReportActions } from './ReportActions';

export function SampleReport({
  lang,
  profile,
  plan,
  results,
  entry,
  select,
  home,
  repeat,
  save,
  sound,
}: {
  lang: Lang;
  profile: string;
  plan: ClinicTestId[];
  results: SimulationResult[];
  entry: SimulationResult;
  select: (row: SimulationResult) => void;
  home: () => void;
  repeat: (id: ClinicTestId) => void;
  save: (row: SimulationResult) => void;
  sound: boolean;
}) {
  const tx = tr(lang);
  const next = plan.find((id) => !results.some((r) => r.testId === id));
  const [cm, setCm] = useState(entry.npcCm === null ? '' : String(entry.npcCm));
  const [invalid, setInvalid] = useState(false);
  const ruler = useRef<HTMLInputElement>(null);
  const overview = useRef<HTMLDetailsElement>(null);
  const missing = entry.quality === 'INVALID';
  const npc = entry.testId === 'npc' && !missing;
  const entered = parseNpcCm(cm);
  const changed =
    npc && (entry.npcCm === null || cm.trim().replace(',', '.') !== String(entry.npcCm));
  const update = () => {
    if (entered === null) {
      setInvalid(true);
      ruler.current?.focus();
      return;
    }
    save({
      ...simulateTrial('npc', entry.scenario, entry.normGroup, entered),
      createdAt: entry.createdAt,
    });
    setCm(String(entered).replace('.', lang === 'vi' ? ',' : '.'));
    setInvalid(false);
    ruler.current?.focus();
  };
  const jobKey = lang + results.map((r) => [r.id, r.createdAt, r.npcCm].join('_')).join('/');
  const visible = changed
    ? { ...entry, rows: entry.rows.filter((row) => row.id !== 'npc') }
    : entry;
  return (
    <SamplePage
      lang={lang}
      id={entry.testId}
      number={plan.length > 1 ? plan.indexOf(entry.testId) + 1 + ' / ' + plan.length : undefined}
      profile={profile}
      back={home}
    >
      <article
        className="sample-findings"
        aria-label={tx('Simulation report', 'Báo cáo mô phỏng')}
        data-testid="result"
        data-quality={entry.quality}
      >
        <Findings lang={lang} session={visible}>
          {npc && (
            <form
              className="npc-form"
              onSubmit={(e) => {
                e.preventDefault();
                update();
              }}
            >
              <label className="control">
                {tx('Sample ruler reading (cm)', 'Số đo thước mẫu (cm)')}
                <input
                  ref={ruler}
                  data-testid="ruler"
                  inputMode="decimal"
                  maxLength={6}
                  autoComplete="off"
                  placeholder={lang === 'vi' ? '6,5' : '6.5'}
                  value={cm}
                  onChange={(e) => {
                    setCm(e.target.value);
                    setInvalid(false);
                  }}
                  aria-invalid={invalid}
                  aria-describedby={
                    !changed
                      ? 'ruler-saved'
                      : invalid
                        ? 'ruler-error ruler-explain'
                        : 'ruler-explain'
                  }
                />
              </label>
              {changed && (
                <button data-testid="apply" type="submit">
                  <Check aria-hidden="true" />
                  {tx('Apply', 'Áp dụng')}
                </button>
              )}
              {invalid && (
                <strong id="ruler-error" role="alert">
                  {tx('Enter a number from 0 to 40 cm.', 'Nhập một số từ 0 đến 40 cm.')}
                </strong>
              )}
              {changed ? (
                <small id="ruler-explain">
                  {tx(
                    'Enter an example such as 6.5 cm. The camera does not measure distance.',
                    'Nhập ví dụ như 6,5 cm. Camera không đo khoảng cách.',
                  )}
                </small>
              ) : (
                <strong id="ruler-saved" role="status">
                  {tx('Sample reading added to the report.', 'Đã thêm số đo mẫu vào báo cáo.')}
                </strong>
              )}
            </form>
          )}
          <div className="sample-actions">
            <button
              className={missing ? undefined : 'secondary'}
              data-testid="retry"
              onClick={() => repeat(entry.testId)}
            >
              <RotateCcw aria-hidden="true" />
              {tx('Retry', 'Làm lại')}
            </button>
            {next ? (
              <button
                data-testid="next"
                className={missing ? 'secondary' : undefined}
                onClick={() => repeat(next)}
              >
                {tx('Next test', 'Bài tiếp theo')}
                <ArrowRight aria-hidden="true" />
              </button>
            ) : (
              !changed && (
                <ReportActions
                  key={jobKey}
                  job={{ rows: results, name: profile, lang, source: 'simulation' }}
                  sound={sound}
                  secondary={missing}
                />
              )
            )}
          </div>
          {plan.length > 1 && (
            <details className="sample-overview" ref={overview}>
              <summary data-testid="overview">
                <ClipboardList aria-hidden="true" />
                <span>{tx('Review test set', 'Xem báo cáo từng bài')}</span>
                <small>
                  {results.length} / {plan.length}
                </small>
                <ChevronDown aria-hidden="true" />
              </summary>
              <nav className="report-rail" aria-label={tx('Test results', 'Kết quả từng bài')}>
                {plan.map((id, i) => {
                  const result = results.find((r) => r.testId === id);
                  return (
                    <button
                      data-testid={'item-' + id}
                      key={id}
                      disabled={!result}
                      aria-current={id === entry.testId ? 'step' : undefined}
                      onClick={() => {
                        if (!result) return;
                        if (overview.current) {
                          overview.current.open = false;
                          overview.current.querySelector('summary')?.focus();
                        }
                        select(result);
                      }}
                    >
                      <span>{i + 1}</span>
                      <span>{testInfo(lang, id).title}</span>
                      <small>
                        {result ? qualityName(lang, result) : tx('Pending', 'Chưa thực hiện')}
                      </small>
                    </button>
                  );
                })}
              </nav>
            </details>
          )}
        </Findings>
      </article>
    </SamplePage>
  );
}
