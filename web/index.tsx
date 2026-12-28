import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Languages,
  LogOut,
  Settings2,
  UserRound,
} from 'lucide-react';
import { watchReviewSession } from './session';
import { Stage } from './Stage';
import {
  replaceTrial,
  simulateTrial,
  sampleSignalAvailable,
  type SimulationResult,
  type Scenario,
} from '../src/clinic/simulation';
import type { ClinicTestId, Lang } from '../src/clinic/types';
import { SampleReport } from './SampleReport';
import { Details, Mark, Modal, TestMenu, tr, useTestMenu } from './ui';

watchReviewSession();
const gated = !!document.querySelector('meta[name=review-remaining]');
const sampleProfiles = ['Alex Taylor', 'Minh Nguyễn', 'Sam Lee'];
type View =
  | { screen: 'home' | 'report' }
  | {
      screen: 'prepare' | 'run';
      plan: ClinicTestId[];
      current: ClinicTestId;
      scenario: Scenario;
      fromReport: boolean;
    };

type SampleSet = {
  plan: ClinicTestId[];
  rows: SimulationResult[];
  selected: SimulationResult;
};
type Popup = 'guide' | 'options' | 'leave' | 'profile' | null;
function Simulation() {
  const [lang, setLang] = useState<Lang>(
    new URLSearchParams(location.search).get('lang') === 'vi' ? 'vi' : 'en',
  );
  const tx = tr(lang);
  const menu = useTestMenu();
  const { restoreFocus } = menu;
  const [view, setView] = useState<View>({ screen: 'home' });
  const [popup, setPopup] = useState<Popup>(null);
  const [profile, setProfile] = useState(0);
  const [sound, setSound] = useState(false);
  const [report, setReport] = useState<SampleSet | null>(null);
  const name = sampleProfiles[profile];
  const begin = (plan: ClinicTestId[], current = plan[0], fromReport = false) =>
    setView({ screen: 'prepare', plan, current, scenario: 'complete', fromReport });
  // Keep the current report intact while preparing or stopping a new attempt.
  const update = (plan: ClinicTestId[], previous: SimulationResult[], result: SimulationResult) => {
    setReport({ plan, rows: replaceTrial(previous, plan, result), selected: result });
    setView({ screen: 'report' });
  };
  const home = () => setView({ screen: 'home' });
  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en-AU' : 'vi';
    document.title = tx(
      'Vestibular Screening Aid | Simulation',
      'Vestibular Screening Aid | Mô phỏng',
    );
  }, [lang, tx]);
  useEffect(() => {
    if (view.screen === 'home' && restoreFocus()) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [view.screen, report?.selected.testId, restoreFocus]);
  if (view.screen === 'run')
    return (
      <Stage
        lang={lang}
        test={view.current}
        scenario={view.scenario}
        sampleSignal={(ms) => sampleSignalAvailable(view.scenario, ms)}
        finish={() =>
          update(
            view.plan,
            view.fromReport && report ? report.rows : [],
            simulateTrial(view.current, view.scenario, profile === 2 ? 'older-adult' : 'adult'),
          )
        }
        cancel={() => setView({ ...view, screen: 'prepare' })}
      />
    );
  const help = () => setPopup('guide');
  const close = () => setPopup(null);
  return (
    <>
      <a className="skip-link" href="#main">
        {tx('Skip to content', 'Đến phần chính')}
      </a>
      <header className="top">
        <div className="wrap top-row">
          <Mark lang={lang} reset={home} />
          <nav aria-label={tx('Workspace tools', 'Công cụ')}>
            <button className="plain" onClick={help} aria-label={tx('Review guide', 'Hướng dẫn')}>
              <CircleHelp />
              <span>{tx('Guide', 'Hướng dẫn')}</span>
            </button>
            <button
              className="plain language"
              data-testid="language"
              onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}
              aria-label={tx('Switch to Vietnamese', 'Chuyển sang tiếng Anh')}
            >
              <Languages />
              {tx('VI', 'EN')}
            </button>
            <button
              className="plain"
              aria-label={tx('Settings', 'Cài đặt')}
              data-testid="options"
              onClick={() => setPopup('options')}
            >
              <Settings2 />
            </button>
            <button
              className="plain"
              aria-label={tx('End session', 'Kết thúc phiên')}
              data-testid="exit"
              onClick={() => setPopup('leave')}
            >
              <LogOut />
            </button>
          </nav>
        </div>
      </header>
      <main tabIndex={-1} className="wrap workspace" id="main">
        {view.screen === 'home' && (
          <>
            <TestMenu
              menu={menu}
              lang={lang}
              start={begin}
              done={
                report?.rows
                  .filter(
                    (r) => r.quality !== 'INVALID' && (r.testId !== 'npc' || r.npcCm !== null),
                  )
                  .map((r) => r.testId) ?? []
              }
              profile={
                <button
                  className="profile"
                  onClick={() => setPopup('profile')}
                  data-testid="profile"
                >
                  <UserRound />
                  <span>
                    <small>{tx('Sample profile', 'Hồ sơ mẫu')}</small>
                    {name}
                  </span>
                  <ChevronDown />
                </button>
              }
            />
            {report && (
              <button
                className="recent secondary"
                id="latest-report"
                onClick={(event) => {
                  menu.remember(event.currentTarget);
                  setView({ screen: 'report' });
                }}
              >
                <ClipboardList />
                {tx('Latest report', 'Báo cáo gần nhất')}
                <ArrowRight />
              </button>
            )}
          </>
        )}
        {view.screen === 'prepare' && (
          <Details
            lang={lang}
            profile={name}
            id={view.current}
            number={
              view.plan.length > 1
                ? view.plan.indexOf(view.current) + 1 + ' / ' + view.plan.length
                : undefined
            }
            start={() => setView({ ...view, screen: 'run' })}
            backToReport={view.fromReport}
            back={view.fromReport ? () => setView({ screen: 'report' }) : home}
          >
            <fieldset
              className="signal-choice"
              data-testid="scenario"
              aria-describedby="signal-help"
            >
              <legend>{tx('Sample signal', 'Tín hiệu mẫu')}</legend>
              <div>
                {(['complete', 'gap', 'lost'] as const).map((signal) => (
                  <label key={signal} className={signal === view.scenario ? 'chosen' : undefined}>
                    <input
                      name="signal"
                      type="radio"
                      value={signal}
                      data-testid={'signal-' + signal}
                      checked={signal === view.scenario}
                      onChange={() => setView({ ...view, scenario: signal })}
                    />
                    {signal === 'complete'
                      ? tx('Complete', 'Đầy đủ')
                      : signal === 'gap'
                        ? tx('Interrupted', 'Gián đoạn')
                        : tx('No signal', 'Mất tín hiệu')}
                  </label>
                ))}
              </div>
              <small role="status" id="signal-help">
                {view.scenario === 'complete'
                  ? tx(
                      'Both eyes have sample data throughout the test.',
                      'Có dữ liệu mẫu của cả hai mắt trong suốt bài.',
                    )
                  : view.scenario === 'gap'
                    ? tx(
                        'Both traces will have a gap where data is missing.',
                        'Đồ thị hai mắt sẽ để trống đoạn thiếu tín hiệu.',
                      )
                    : tx(
                        'No curves or metrics will be generated.',
                        'Bài này sẽ không có đồ thị hoặc chỉ số.',
                      )}
              </small>
            </fieldset>
          </Details>
        )}
        {view.screen === 'report' && report && (
          <SampleReport
            lang={lang}
            profile={name}
            results={report.rows}
            entry={report.selected}
            select={(selected) => setReport({ ...report, selected })}
            plan={report.plan}
            repeat={(id) => begin(report.plan, id, true)}
            home={home}
            save={(result) => update(report.plan, report.rows, result)}
            sound={sound}
          />
        )}
      </main>
      <footer className="wrap base">
        <span>
          {tx(
            'Simulated data only. For evaluation, not clinical use.',
            'Dữ liệu mô phỏng phục vụ đánh giá. Không dùng để khám.',
          )}
        </span>
        <a href="/licences.txt" target="_blank" rel="noreferrer">
          {tx('Licences', 'Giấy phép')}
        </a>
      </footer>
      {popup === 'guide' && (
        <Modal lang={lang} title={tx('Simulation guide', 'Hướng dẫn mô phỏng')} close={close}>
          <BookOpen className="modal-glyph" />
          <ol>
            <li>
              {tx(
                'Choose a fictional profile. The simulation never requests a camera.',
                'Chọn hồ sơ giả lập. Bản mô phỏng không yêu cầu camera.',
              )}
            </li>
            <li>
              {tx(
                'Run the six-test set or an individual test. The countdown lasts three seconds.',
                'Chạy bộ sáu bài hoặc chọn bài đơn. Đồng hồ đếm ngược ba giây.',
              )}
            </li>
            <li>
              {tx(
                'Try an interrupted or absent signal and compare the chart. Stop if the movement feels uncomfortable.',
                'Thử tín hiệu gián đoạn hoặc mất hoàn toàn rồi so sánh biểu đồ. Dừng nếu thấy khó chịu.',
              )}
            </li>
            <li>
              {tx(
                'Run NPC separately and enter the example ruler reading.',
                'Chạy NPC riêng và nhập số đo thước mẫu.',
              )}
            </li>
          </ol>
          <button onClick={close}>{tx('Got it', 'Đã hiểu')}</button>
        </Modal>
      )}
      {popup === 'profile' && (
        <Modal lang={lang} title={tx('Sample profiles', 'Hồ sơ mẫu')} close={close}>
          <p>
            {tx(
              'These profiles are for simulation only. Switching profiles clears the current results.',
              'Hồ sơ chỉ dùng để mô phỏng. Đổi hồ sơ sẽ xóa kết quả hiện tại.',
            )}
          </p>
          {sampleProfiles.map((p, i) => (
            <button
              key={p}
              aria-pressed={profile === i}
              className={profile === i ? '' : 'secondary'}
              onClick={() => {
                if (i !== profile) {
                  menu.reset();
                  setProfile(i);
                  setReport(null);
                  home();
                }
                close();
              }}
            >
              <UserRound />
              {p} <span>{i === 2 ? tx('Older adult', 'Cao tuổi') : tx('Adult', 'Người lớn')}</span>
            </button>
          ))}
        </Modal>
      )}
      {popup === 'options' && (
        <Modal lang={lang} title={tx('Simulation settings', 'Cài đặt mô phỏng')} close={close}>
          <label className="control">
            {tx('Language', 'Ngôn ngữ')}
            <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
              <option value="en">English</option>
              <option value="vi">Tiếng Việt</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />
            {tx('Play a soft sound after PDF export', 'Phát âm nhẹ khi xuất PDF xong')}
          </label>
          <p>
            {tx(
              'Settings and sample results last until you reload or sign out.',
              'Cài đặt và kết quả mẫu bị xóa khi tải lại hoặc đăng xuất.',
            )}
          </p>
          <button onClick={close}>{tx('Done', 'Xong')}</button>
        </Modal>
      )}
      {popup === 'leave' && (
        <Modal lang={lang} title={tx('End this simulation?', 'Kết thúc mô phỏng?')} close={close}>
          <p>
            {gated
              ? tx(
                  'This clears the current sample data. Enter your access code to return.',
                  'Thao tác sẽ xóa dữ liệu mẫu hiện có. Dùng mã truy cập để vào lại.',
                )
              : tx(
                  'This clears all sample results and resets your settings.',
                  'Thao tác sẽ xóa kết quả mẫu và đặt lại cài đặt.',
                )}
          </p>
          <form
            method="post"
            action="/logout"
            onSubmit={(event) => {
              if (!gated) {
                event.preventDefault();
                location.reload();
              }
            }}
          >
            <button type="submit">{tx('End session', 'Kết thúc phiên')}</button>
          </form>
          <button className="secondary" onClick={close}>
            {tx('Cancel', 'Hủy')}
          </button>
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Simulation />);
