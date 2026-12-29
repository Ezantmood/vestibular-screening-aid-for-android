import { useState, useEffect } from 'react';
import {
  UsersRound,
  Activity,
  History,
  Settings2,
  Lock,
  LogOut,
  BookOpen,
  Languages,
  WifiOff,
  ArrowLeftRight,
  UserRound,
  ArrowRight,
} from 'lucide-react';
import { dialogTrigger, GoBack, Mark, Modal, TestMenu, tr, useTestMenu } from '../web/ui';
import { useClinic } from './context';
import {
  HistoryList,
  type ListPosition,
  type HistoryPosition,
  PatientIdentifiers,
  PatientList,
  RecordEditor,
  RecordPage,
  Records,
} from './Patients';
import { SavedReport, Trends } from './Reports';
import { Settings } from './Settings';
import { TestFlow } from './TestFlow';
import type { ClinicTestId } from '../src/clinic/types';
import type { Result, TrialDraft } from './records';
import { Drafts } from './Drafts';

type Route =
  | { page: 'records' | 'settings' }
  | { page: 'history'; position?: HistoryPosition }
  | { page: 'patient' | 'compare'; id: string; position?: HistoryPosition }
  | { page: 'edit'; id?: string }
  | { page: 'tests'; id: string | null }
  | {
      page: 'report';
      id: string;
      returnTo: string | null;
      downloadIds?: string[];
      position?: HistoryPosition;
    }
  | { page: 'run'; id: string | null; tests: ClinicTestId[]; initial?: TrialDraft };

export function Workspace({ online, success }: { online: boolean; success: string | null }) {
  const { view, lang, busy, commit, lock, logout } = useClinic(),
    tx = tr(lang);
  const menu = useTestMenu();
  const { restoreFocus } = menu;
  const [route, setRoute] = useState<Route>({ page: 'records' });
  const [directory, rememberDirectory] = useState<ListPosition>();
  const [popup, pop] = useState<'guide' | 'switch' | 'exit' | null>(
    view.settings.tutorialSeen ? null : 'guide',
  );
  const close = () => pop(null);
  const activeId = 'id' in route ? route.id : null;
  const patient = view.patients.find((p) => p.id === activeId && !p.deletedAt);
  const item = route.page === 'report' ? view.sessions.find((s) => s.id === route.id) : undefined;
  const records = () => setRoute({ page: 'records' });
  const nav = {
    patient: (id: string) => setRoute({ page: 'patient', id }),
    edit: (id?: string) => setRoute({ page: 'edit', id }),
    tests: (id: string | null) => {
      if (route.page !== 'tests' || route.id !== id) menu.reset();
      setRoute({ page: 'tests', id });
    },
    report: (entry: Result, position: HistoryPosition) =>
      setRoute({
        page: 'report',
        id: entry.id,
        position,
        returnTo: route.page === 'patient' ? route.id : null,
      }),
    history: () => setRoute({ page: 'history' }),
  };
  const settings = () => setRoute({ page: 'settings' });
  const selected =
    route.page === 'tests'
      ? 'tests'
      : route.page === 'history' || route.page === 'report'
        ? 'history'
        : route.page === 'settings'
          ? 'settings'
          : 'records';
  const tutorial = () => pop('guide');
  useEffect(() => {
    if (route.page === 'tests' && restoreFocus()) return;
    const position =
      route.page === 'records'
        ? directory
        : route.page === 'history' || route.page === 'patient'
          ? route.position
          : undefined;
    if (position) {
      const row = document.querySelector<HTMLElement>('[data-return-row]');
      if (row) {
        window.scrollTo(0, position.top);
        row.focus({ preventScroll: true });
        const box = row.getBoundingClientRect();
        if (box.bottom <= 0 || box.top >= window.innerHeight)
          row.scrollIntoView({ block: 'nearest' });
        return;
      }
    }
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [route, restoreFocus, directory]);
  if (route.page === 'run' && (route.id === null || patient))
    return (
      <TestFlow
        plan={route.tests}
        initial={route.initial}
        patient={patient ?? null}
        cancel={() => setRoute({ page: 'tests', id: route.id })}
        done={(downloadIds) => {
          if (downloadIds)
            setRoute({ page: 'report', id: downloadIds[0], returnTo: route.id, downloadIds });
          else if (route.id) nav.patient(route.id);
          else nav.history();
        }}
      />
    );
  const tabs = [
    { id: 'records', title: tx('Records', 'Hồ sơ'), icon: UsersRound, go: records },
    {
      id: 'tests',
      title: tx('Tests', 'Đo thử'),
      icon: Activity,
      go: () => nav.tests(route.page === 'patient' || route.page === 'tests' ? route.id : null),
    },
    { id: 'history', title: tx('History', 'Lịch sử'), icon: History, go: nav.history },
    { id: 'settings', title: tx('Settings', 'Cài đặt'), icon: Settings2, go: settings },
  ];
  return (
    <>
      <a className="skip-link" href="#main">
        {tx('Skip to content', 'Đến phần chính')}
      </a>
      <header className="top">
        <div className="wrap clinic-bar">
          <Mark lang={lang} reset={records} />
          <nav aria-label={tx('Workspace', 'Không gian làm việc')}>
            {tabs.map(({ id, title, go, icon: Icon }) => (
              <button
                key={id}
                data-testid={'tab-' + id}
                className="plain"
                onClick={go}
                aria-current={selected === id ? 'page' : undefined}
              >
                <Icon />
                {title}
              </button>
            ))}
          </nav>
          <div className="tools">
            <button
              className="plain"
              data-testid="language"
              disabled={busy}
              aria-label={tx('Switch to Vietnamese', 'Chuyển sang tiếng Anh')}
              onClick={() =>
                void commit({ type: 'settings', patch: { language: lang === 'en' ? 'vi' : 'en' } })
              }
            >
              <Languages />
              {tx('VI', 'EN')}
            </button>
            {view.unlock && (
              <button
                className="plain"
                aria-label={tx('Lock', 'Khóa')}
                data-testid="lock"
                onClick={lock}
              >
                <Lock />
              </button>
            )}
            <button
              className="plain"
              data-testid="exit"
              aria-label={tx('Sign out', 'Đăng xuất')}
              {...dialogTrigger}
              onClick={() => pop('exit')}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main tabIndex={-1} className="wrap workspace task-workspace" id="main">
        <div className="lab-meta">
          {route.page === 'tests' ? (
            <span className="trial-note">
              {tx(
                'Fictional records only | Unscored trials, no clinical use',
                'Chỉ dùng hồ sơ giả | Đo thử không chấm điểm hay chẩn đoán',
              )}
            </span>
          ) : (
            <span>
              {tx('Research preview', 'Bản thử nghiệm')} |{' '}
              {tx('Fictional records only', 'Chỉ dùng hồ sơ giả lập')}
            </span>
          )}
          <span className="save-confirm" role="status">
            {success}
          </span>
          {!online && (
            <span role="status" className="offline-indicator">
              <WifiOff aria-hidden="true" />
              {tx('Offline', 'Ngoại tuyến')}
            </span>
          )}
          {(route.page === 'records' || route.page === 'history' || route.page === 'tests') && (
            <Drafts
              resume={(d) => {
                menu.reset();
                setRoute({ page: 'run', id: d.patientId, tests: d.plan, initial: d });
              }}
            />
          )}
        </div>
        {route.page === 'records' && (
          <Records
            nav={nav}
            position={directory}
            select={(id, query) => {
              rememberDirectory({ selected: id, query, top: window.scrollY });
              nav.patient(id);
            }}
          />
        )}
        {route.page === 'edit' && (!route.id || patient) && (
          <RecordEditor
            key={route.id}
            item={patient}
            saved={nav.patient}
            close={() => (route.id ? nav.patient(route.id) : records())}
          />
        )}
        {route.page === 'patient' && patient && (
          <RecordPage
            item={patient}
            position={route.position}
            nav={nav}
            back={records}
            compare={() => setRoute({ page: 'compare', id: patient.id })}
          />
        )}
        {route.page === 'compare' && patient && (
          <Trends id={patient.id} back={() => nav.patient(patient.id)} />
        )}
        {route.page === 'history' && (
          <section className="narrow stack">
            <h1>{tx('Test history', 'Lịch sử kiểm tra')}</h1>
            <section className="sheet">
              <HistoryList
                list={view.sessions}
                report={nav.report}
                position={route.position}
                showNames
              />
            </section>
          </section>
        )}
        {route.page === 'report' && item && (
          <SavedReport
            key={item.id}
            item={item}
            fromRecord={!!route.returnTo}
            downloadIds={route.downloadIds}
            back={() =>
              setRoute(
                route.returnTo
                  ? { page: 'patient', id: route.returnTo, position: route.position }
                  : { page: 'history', position: route.position },
              )
            }
          />
        )}
        {route.page === 'tests' && (route.id === null || patient) && (
          <>
            {patient && (
              <GoBack
                lang={lang}
                onClick={() => nav.patient(patient.id)}
                label={tx('Back to record', 'Về hồ sơ')}
              />
            )}
            <TestMenu
              menu={menu}
              lang={lang}
              simulation={false}
              done={[]}
              start={(tests) => setRoute({ page: 'run', tests, id: route.id })}
              profile={
                <button
                  className="profile"
                  data-testid="choose"
                  {...dialogTrigger}
                  onClick={() => pop('switch')}
                >
                  <UserRound aria-hidden="true" />
                  {patient ? (
                    <span>
                      <small>{tx('Change record', 'Đổi hồ sơ')}</small>
                      {patient.name}
                      <PatientIdentifiers patient={patient} compact />
                    </span>
                  ) : (
                    <span>{tx('Choose a record (optional)', 'Chọn hồ sơ nếu cần')}</span>
                  )}
                  {patient && <ArrowLeftRight aria-hidden="true" />}
                </button>
              }
            />
          </>
        )}
        {route.page === 'settings' && <Settings guide={tutorial} />}
        {activeId && !(route.page === 'report' ? item : patient) && (
          <section className="sheet stack">
            <p role="alert">
              {tx('This record is no longer available.', 'Không còn truy cập được hồ sơ này.')}
            </p>
            <button onClick={records}>{tx('Back to records', 'Về danh sách')}</button>
          </section>
        )}
      </main>
      <footer className="wrap base">
        <button className="plain" {...dialogTrigger} onClick={tutorial}>
          <BookOpen />
          {tx('Guide', 'Hướng dẫn')}
        </button>
        <a href="/licences.txt" target="_blank" rel="noreferrer">
          {tx('Licences', 'Giấy phép')}
        </a>
      </footer>
      {popup === 'guide' && (
        <Modal title={tx('Before your first test', 'Trước bài kiểm tra')} lang={lang} close={close}>
          <ol>
            <li>
              {tx(
                'Use a fictional record or test anonymously. Leave out real health details.',
                'Dùng hồ sơ giả hoặc đo ẩn danh. Không nhập thông tin sức khỏe thật.',
              )}
            </li>
            <li>
              {tx(
                'Keep the screen upright at eye level. Light your face evenly without glare.',
                'Cố định màn hình ngang tầm mắt. Chiếu sáng đều từ phía trước, tránh chói.',
              )}
            </li>
            <li>
              {tx(
                'Centre one face so both eyes are visible. Keep the same distance throughout.',
                'Giữ một khuôn mặt ở giữa khung, thấy rõ hai mắt. Giữ nguyên khoảng cách khi căn mắt và đo.',
              )}
            </li>
            <li>
              {tx(
                'Stop if the movement feels uncomfortable. Results are experimental and cannot guide care.',
                'Dừng nếu chuyển động gây khó chịu. Kết quả thử nghiệm không dùng để quyết định điều trị.',
              )}
            </li>
          </ol>
          <button
            data-testid="tutorial-done"
            disabled={busy}
            onClick={async () => {
              if (!view.settings.tutorialSeen)
                await commit({ type: 'settings', patch: { tutorialSeen: true } });
              close();
            }}
          >
            {tx('Continue', 'Tiếp tục')}
            <ArrowRight />
          </button>
        </Modal>
      )}
      {popup === 'switch' && route.page === 'tests' && (route.id === null || patient) && (
        <Modal title={tx('Choose a record', 'Chọn hồ sơ')} lang={lang} close={close}>
          <button
            className="secondary"
            onClick={() => {
              nav.tests(null);
              close();
            }}
          >
            {tx('Continue without a record', 'Đo thử ẩn danh')}
          </button>
          <PatientList
            selectOnly
            pick={(id) => {
              nav.tests(id);
              close();
            }}
          />
        </Modal>
      )}
      {popup === 'exit' && (
        <Modal
          title={
            view.settings.wipeOnLogout
              ? tx('Erase my records and sign out?', 'Xóa hồ sơ của tôi và đăng xuất?')
              : tx('Sign out?', 'Đăng xuất?')
          }
          lang={lang}
          close={close}
        >
          <strong>{view.profile.email}</strong>
          <p>
            {view.settings.wipeOnLogout
              ? tx(
                  'This permanently removes all of your records, results, settings and logo from this browser. Other accounts keep their records. Downloaded PDFs remain.',
                  'Xóa vĩnh viễn hồ sơ, kết quả, tùy chọn và logo của bạn trên trình duyệt này. Tài khoản khác giữ nguyên hồ sơ. Tệp PDF đã tải vẫn còn.',
                )
              : tx(
                  'Your encrypted records will stay on this browser. Unsaved changes will be lost.',
                  'Hồ sơ đã mã hóa vẫn trên trình duyệt này. Thay đổi chưa lưu sẽ mất.',
                )}
          </p>
          <button
            className={view.settings.wipeOnLogout ? 'danger-fill' : ''}
            data-testid="confirm-exit"
            disabled={busy}
            onClick={() => void logout()}
          >
            {view.settings.wipeOnLogout
              ? tx('Erase my records and sign out', 'Xóa hồ sơ của tôi và đăng xuất')
              : tx('Sign out', 'Đăng xuất')}
          </button>
          <button className="secondary" onClick={close}>
            {tx('Cancel', 'Hủy')}
          </button>
        </Modal>
      )}
    </>
  );
}
