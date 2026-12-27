import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CameraOff,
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
  type SimulationResult,
  type Scenario,
} from '../src/clinic/simulation';
import type { ClinicTestId, Lang } from '../src/clinic/types';
import { SampleReport } from './SampleReport';
import { Details, Mark, Modal, TestMenu, tr, useTestMenu } from './ui';

watchReviewSession();
const sampleProfiles = ['Alex Taylor', 'Minh Nguyễn', 'Sam Lee'];
type Screen = 'home' | 'prepare' | 'run' | 'report';
type Popup = 'guide' | 'options' | 'leave' | 'profile' | null;
function Simulation() {
  const [lang, setLang] = useState<Lang>(
    new URLSearchParams(location.search).get('lang') === 'vi' ? 'vi' : 'en',
  );
  const tx = tr(lang);
  const menu = useTestMenu();
  const { restoreFocus } = menu;
  const [screen, setScreen] = useState<Screen>('home');
  const [popup, setPopup] = useState<Popup>(null);
  const [profile, setProfile] = useState(0);
  const [scenario, setScenario] = useState<Scenario>('complete');
  const [sound, setSound] = useState(false);
  const [plan, setPlan] = useState<ClinicTestId[]>(['smooth-pursuit']);
  const [results, setResults] = useState<SimulationResult[]>([]);
  const [index, setIndex] = useState(0);
  const [last, setLast] = useState<SimulationResult[]>([]);
  const [lastPlan, setLastPlan] = useState<ClinicTestId[]>([]);
  const [retaking, setRetaking] = useState(false);
  const current = plan[index];
  const name = sampleProfiles[profile];
  const begin = (list: ClinicTestId[]) => {
    setPlan(list);
    setIndex(0);
    setScenario('complete');
    setResults([]);
    setRetaking(false);
    setScreen('prepare');
  };
  const update = (result: SimulationResult) => {
    const changed = replaceTrial(results, plan, result);
    setResults(changed);
    setLast(changed);
    setLastPlan(plan);
  };
  const finish = () => {
    update(simulateTrial(current, scenario, profile === 2 ? 'older-adult' : 'adult'));
    setScreen('report');
  };
  const repeat = (id: ClinicTestId) => {
    setIndex(plan.indexOf(id));
    setScenario('complete');
    setRetaking(true);
    setScreen('prepare');
  };
  const home = () => setScreen('home');
  const resume = () => {
    setPlan(lastPlan);
    setIndex(0);
    setResults(last);
    setScreen('report');
  };
  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en-AU' : 'vi';
    document.title = tx(
      'Vestibular Screening Aid | Simulation',
      'Vestibular Screening Aid | Mô phỏng',
    );
  }, [lang, tx]);
  useEffect(() => {
    if (screen === 'home' && restoreFocus()) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [screen, index, restoreFocus]);
  if (screen === 'run')
    return (
      <Stage
        lang={lang}
        test={current}
        scenario={scenario}
        finish={finish}
        cancel={() => setScreen('prepare')}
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
          {screen !== 'home' && (
            <div className="mode">
              <CameraOff />
              {tx('Simulation', 'Mô phỏng')}
            </div>
          )}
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
        {screen === 'home' && (
          <>
            <TestMenu
              menu={menu}
              lang={lang}
              start={begin}
              done={last.filter((r) => r.quality !== 'INVALID').map((r) => r.testId)}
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
            {last.length > 0 && (
              <button className="recent secondary" onClick={resume}>
                <ClipboardList />
                {tx('Latest report', 'Báo cáo gần nhất')}
                <ArrowRight />
              </button>
            )}
          </>
        )}
        {screen === 'prepare' && (
          <Details
            lang={lang}
            id={current}
            number={plan.length > 1 ? index + 1 + ' / ' + plan.length : undefined}
            start={() => setScreen('run')}
            back={retaking ? () => setScreen('report') : home}
          >
            <label className="control">
              {tx('Sample signal', 'Tín hiệu mẫu')}
              <select
                value={scenario}
                data-testid="scenario"
                onChange={(e) => setScenario(e.target.value as Scenario)}
              >
                <option value="complete">{tx('Complete', 'Đầy đủ')}</option>
                <option value="gap">{tx('Brief interruption', 'Gián đoạn ngắn')}</option>
                <option value="lost">{tx('No signal', 'Mất tín hiệu')}</option>
              </select>
            </label>
          </Details>
        )}
        {screen === 'report' && results.length > 0 && (
          <SampleReport
            lang={lang}
            profile={name}
            results={results}
            initial={current}
            plan={plan}
            repeat={repeat}
            home={home}
            save={update}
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
        <Modal lang={lang} title={tx('Review guide', 'Hướng dẫn đánh giá')} close={close}>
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
              'These are fictional. Switching profiles clears the current set.',
              'Các hồ sơ đều là giả lập. Đổi hồ sơ sẽ xóa bộ kết quả hiện tại.',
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
                  setLast([]);
                  setResults([]);
                  setPlan(['smooth-pursuit']);
                  setIndex(0);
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
        <Modal lang={lang} title={tx('Settings', 'Cài đặt')} close={close}>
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
        <Modal lang={lang} title={tx('End this session?', 'Kết thúc phiên này?')} close={close}>
          <p>
            {tx(
              'This clears the current sample data. Enter your access code to return.',
              'Thao tác sẽ xóa dữ liệu mẫu hiện có. Dùng mã truy cập để vào lại.',
            )}
          </p>
          <form
            method="post"
            action="/logout"
            onSubmit={(event) => {
              if (!document.querySelector('meta[name=review-remaining]')) {
                event.preventDefault();
                location.replace('/');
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
