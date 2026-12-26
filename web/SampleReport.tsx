import { useState } from 'react';
import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { testInfo } from '../src/clinic/copy';
import { parseNpcCm } from '../src/clinic/protocols';
import { simulateTrial, type SimulationResult } from '../src/clinic/simulation';
import type { Lang, ClinicTestId } from '../src/clinic/types';
import { Findings, GoBack, qualityName, tr } from './ui';
import { ReportActions } from './ReportActions';

export function SampleReport({
  lang,
  profile,
  plan,
  results,
  initial,
  home,
  repeat,
  save,
  sound,
}: {
  lang: Lang;
  profile: string;
  plan: ClinicTestId[];
  results: SimulationResult[];
  initial: ClinicTestId;
  home: () => void;
  repeat: (id: ClinicTestId) => void;
  save: (row: SimulationResult) => void;
  sound: boolean;
}) {
  const tx = tr(lang);
  const [selected, setSelected] = useState(initial);
  const entry = results.find((r) => r.testId === selected) ?? results[0];
  const next = plan.find((id) => !results.some((r) => r.testId === id));
  const [cm, setCm] = useState(entry.npcCm === null ? '' : String(entry.npcCm));
  const [invalid, setInvalid] = useState(false);
  const npc = entry.testId === 'npc' && entry.quality !== 'INVALID';
  const entered = parseNpcCm(cm);
  const changed = npc && (entry.npcCm === null || entered !== entry.npcCm);
  const update = () => {
    if (entered === null) {
      setInvalid(true);
      return;
    }
    save({
      ...simulateTrial('npc', entry.scenario, entry.normGroup, entered),
      createdAt: entry.createdAt,
    });
    setInvalid(false);
  };
  const jobKey = lang + results.map((r) => [r.id, r.createdAt, r.npcCm].join('_')).join('/');
  return (
    <>
      <GoBack lang={lang} onClick={home} />
      <div className="line report-heading">
        <div>
          <span className="overline">{tx('Simulation report', 'Báo cáo mô phỏng')}</span>
          <h1>{profile}</h1>
        </div>
        {next ? (
          <button data-testid="next" onClick={() => repeat(next)}>
            {tx('Next test', 'Bài tiếp theo')}
            <ArrowRight />
          </button>
        ) : (
          !changed && (
            <ReportActions
              key={jobKey}
              job={{ rows: results, name: profile, lang, source: 'simulation' }}
              sound={sound}
            />
          )
        )}
      </div>
      <div className={plan.length > 1 ? 'report-split' : ''}>
        {plan.length > 1 && (
          <nav
            className="report-rail page-content"
            aria-label={tx('Test results', 'Kết quả từng bài')}
          >
            <h2>
              {tx('Test set', 'Bộ bài')}{' '}
              <span>
                {results.length} / {plan.length}
              </span>
            </h2>
            {plan.map((id, i) => {
              const result = results.find((r) => r.testId === id);
              return (
                <button
                  data-testid={'item-' + id}
                  key={id}
                  disabled={!result}
                  aria-current={id === entry.testId ? 'step' : undefined}
                  onClick={() => setSelected(id)}
                >
                  <span>{i + 1}</span>
                  <span>
                    {testInfo(lang, id).title}
                    <small>
                      {result ? qualityName(lang, result) : tx('Pending', 'Chưa thực hiện')}
                    </small>
                  </span>
                </button>
              );
            })}
          </nav>
        )}
        <article
          className="page-content findings"
          data-testid="result"
          data-quality={entry.quality}
        >
          <div className="line">
            <h2>{testInfo(lang, entry.testId).title}</h2>
            <button className="secondary" data-testid="retry" onClick={() => repeat(entry.testId)}>
              <RotateCcw />
              {tx('Retry', 'Làm lại')}
            </button>
          </div>
          {npc && (
            <form
              className="npc-form"
              onSubmit={(e) => {
                e.preventDefault();
                update();
              }}
            >
              <label className="control">
                {tx('Example ruler reading (cm)', 'Số đo thước mẫu (cm)')}
                <input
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
                  aria-describedby="ruler-explain"
                />
              </label>
              <button data-testid="apply" type="submit">
                <Check />
                {tx('Apply', 'Áp dụng')}
              </button>
              <small id="ruler-explain">
                {tx(
                  'Enter an example such as 6.5 cm. The camera does not measure distance.',
                  'Nhập ví dụ như 6,5 cm. Camera không đo khoảng cách.',
                )}
              </small>
              {invalid && (
                <strong role="alert">
                  {tx('Enter a number from 0 to 40.', 'Nhập số từ 0 đến 40.')}
                </strong>
              )}
              {!changed && (
                <strong role="status">
                  {tx('Example saved for this report.', 'Đã ghi số mẫu vào báo cáo này.')}
                </strong>
              )}
            </form>
          )}
          <Findings lang={lang} session={entry} />
          {entry.testId === 'npc' && entry.scenario === 'gap' && (
            <p className="footnote">
              {tx(
                'The interruption obscured the break. Break and recovery times are withheld.',
                'Gián đoạn trùng với lúc mất hội tụ. Hai mốc thời gian được để trống.',
              )}
            </p>
          )}
          {next && (
            <button className="next-bottom" onClick={() => repeat(next)}>
              {testInfo(lang, next).title}
              <ArrowRight />
            </button>
          )}
        </article>
      </div>
    </>
  );
}
