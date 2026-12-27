import { measured } from './capture/measurement';
import { useState, type FormEvent } from 'react';
import {
  Search,
  ArchiveRestore,
  Trash2,
  UserPlus,
  ChevronRight,
  Pencil,
  UserRound,
  Plus,
  History,
  Activity,
  UserRoundMinus,
  ShieldCheck,
  ArrowRight,
  SearchX,
} from 'lucide-react';
import { daysLeft, searchPatients, deletedPatients, patientFieldError } from '../src/clinic/rules';
import type { Patient, Sex } from '../src/clinic/types';
import { CameraLimit, TestGlyph, GoBack, Modal, tr, qualityName } from '../web/ui';
import { resultDate } from '../src/clinic/reportValues';
import { testInfo } from '../src/clinic/copy';
import { type Result, recordId, type FormFields } from './records';
import { useClinic } from './context';
import { sexName } from './strings';

type Navigate = {
  patient: (id: string) => void;
  edit: (id?: string) => void;
  tests: (id: string | null) => void;
  report: (entry: Result) => void;
};
export function initials(name: string) {
  return Array.from(
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((s) => s[0])
      .slice(0, 2)
      .join(''),
  )
    .join('')
    .toUpperCase();
}
// Record IDs are unique per owner, not across the administrator's entire list.
export function PatientIdentifiers({
  patient,
  compact = false,
}: {
  patient: Patient;
  compact?: boolean;
}) {
  const { view, lang } = useClinic();
  const tx = tr(lang);
  const owner =
    patient.ownerUid === view.profile.uid
      ? undefined
      : view.staff.find((person) => person.uid === patient.ownerUid);
  return (
    <small className="record-detail">
      {patient.externalId && (
        <span>
          {tx('ID ', 'Mã ')}
          {patient.externalId}
        </span>
      )}
      {(!compact || !patient.externalId) && (
        <span>
          {tx('Born ', 'Sinh ')}
          {patient.birthDate}
        </span>
      )}
      {owner && (
        <span>
          {tx('Owner ', 'Phụ trách ')}
          {owner.name || owner.email}
        </span>
      )}
    </small>
  );
}

export function PatientList({
  pick,
  selectOnly = false,
}: {
  pick: (id: string) => void;
  selectOnly?: boolean;
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const [removed, setRemoved] = useState(false);
  const [query, setQuery] = useState('');
  const [now] = useState(() => Date.now());
  const bin = deletedPatients(view.patients, now);
  const list = removed ? bin : searchPatients(view.patients, query, now);
  return (
    <div className="record-list">
      <div className="record-tools">
        {removed ? (
          <h2>{tx('Recently deleted', 'Đã xóa gần đây')}</h2>
        ) : (
          <label className="search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              data-testid="search"
              onChange={(e) => setQuery(e.target.value)}
              aria-label={tx('Search records by name or ID', 'Tìm hồ sơ theo tên hoặc mã')}
              placeholder={tx('Search by name or ID', 'Tìm tên hoặc mã')}
            />
          </label>
        )}
        {!selectOnly && (
          <button className="plain" data-testid="trash" onClick={() => setRemoved(!removed)}>
            {removed ? <UserRound aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
            {removed ? tx('Active records', 'Hồ sơ hiện có') : tx('Deleted', 'Đã xóa')}
            {!removed && bin.length > 0 && <span>({bin.length})</span>}
          </button>
        )}
      </div>
      {removed && (
        <p className="restore-note">
          {tx(
            'You can restore a record and its results for 30 days after deletion.',
            'Có thể khôi phục hồ sơ và kết quả trong 30 ngày sau khi xóa.',
          )}
        </p>
      )}
      <div className="entry-list">
        {!list.length && (
          <div className="empty" role="status">
            {removed ? <Trash2 /> : query ? <SearchX /> : <UserRound />}
            <strong>
              {removed
                ? tx('No deleted records', 'Chưa có hồ sơ đã xóa')
                : query
                  ? tx('No matching records', 'Không tìm thấy hồ sơ')
                  : tx('No records yet', 'Chưa có hồ sơ')}
            </strong>
            {!removed &&
              (query ? (
                <button className="plain" onClick={() => setQuery('')}>
                  {tx('Clear search', 'Xóa tìm kiếm')}
                </button>
              ) : (
                <p>
                  {selectOnly
                    ? tx(
                        'Choose Anonymous or create a record in Records.',
                        'Chọn Ẩn danh hoặc tạo mới trong mục Hồ sơ.',
                      )
                    : tx(
                        'Create a fictional record or continue anonymously.',
                        'Tạo một hồ sơ giả hoặc kiểm tra ẩn danh.',
                      )}
                </p>
              ))}
          </div>
        )}
        {list.map((p) => (
          <button
            key={p.id}
            data-testid={removed ? 'restore' : 'person'}
            className="entry"
            disabled={busy}
            onClick={async () => {
              if (removed) await commit({ type: 'restore', id: p.id }, true);
              else pick(p.id);
            }}
          >
            <span className="initial" aria-hidden="true">
              {initials(p.name)}
            </span>
            <span>
              <strong>{p.name}</strong>
              <PatientIdentifiers patient={p} />
            </span>
            {removed ? (
              <span className="restore">
                <ArchiveRestore />
                {tx('Restore', 'Khôi phục')}{' '}
                <small>
                  {daysLeft(p, now)} {tx('days left', 'ngày còn lại')}
                </small>
              </span>
            ) : (
              <ChevronRight />
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RecordEditor({
  item,
  close,
  saved,
}: {
  item?: Patient;
  close: () => void;
  saved: (id: string) => void;
}) {
  const { lang, busy, commit } = useClinic(),
    tx = tr(lang);
  const [form, setForm] = useState<FormFields>({
    name: item?.name ?? '',
    birthDate: item?.birthDate ?? '',
    sex: item?.sex ?? 'unspecified',
    externalId: item?.externalId ?? '',
    notes: item?.notes ?? '',
  });
  const [error, setError] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const missing = patientFieldError(form, new Date().getTime());
    if (missing) {
      setError(
        missing === 'name'
          ? tx('Enter a name.', 'Nhập họ tên.')
          : tx(
              'Choose a valid birth date, up to today.',
              'Chọn ngày sinh hợp lệ, không sau hôm nay.',
            ),
      );
      return;
    }
    const id = item?.id ?? recordId();
    setError('');
    if (await commit({ type: 'patient', id, fields: form, create: !item }, true)) saved(id);
  };
  return (
    <section className="narrow stack">
      <GoBack lang={lang} onClick={close} label={tx('Back', 'Quay lại')} />
      <h1>{item ? tx('Edit record', 'Chỉnh sửa hồ sơ') : tx('New record', 'Tạo hồ sơ')}</h1>
      <form onSubmit={save} method="post" className="sheet stack">
        <p className="notice">
          {tx(
            'Use a fictional profile for this research preview. Records are saved only in this browser.',
            'Chỉ dùng hồ sơ giả lập khi thử nghiệm. Hồ sơ chỉ lưu trong trình duyệt này.',
          )}
        </p>
        <label>
          {tx('Full name', 'Họ và tên')}
          <input
            data-testid="person-name"
            value={form.name}
            required
            autoComplete="off"
            maxLength={80}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <div className="form-grid">
          <label>
            {tx('Date of birth', 'Ngày sinh')}
            <input
              data-testid="birth"
              type="date"
              required
              value={form.birthDate}
              onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
            />
          </label>
          <label>
            {tx('Sex', 'Giới tính')}
            <select
              data-testid="sex"
              value={form.sex}
              onChange={(e) => setForm({ ...form, sex: e.target.value as Sex })}
            >
              {(['unspecified', 'female', 'male', 'other'] as Sex[]).map((s) => (
                <option key={s} value={s}>
                  {sexName(lang, s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          {tx('Record ID (optional)', 'Mã hồ sơ (tùy chọn)')}
          <input
            data-testid="external-id"
            value={form.externalId}
            autoComplete="off"
            maxLength={40}
            onChange={(e) => setForm({ ...form, externalId: e.target.value })}
          />
        </label>
        <label>
          {tx('Notes (optional)', 'Ghi chú (tùy chọn)')}
          <textarea
            data-testid="person-notes"
            rows={4}
            value={form.notes}
            maxLength={2000}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
        <div className="action-line">
          <button type="submit" data-testid="save-person" disabled={busy}>
            {busy ? tx('Saving…', 'Đang lưu…') : tx('Save record', 'Lưu hồ sơ')}
          </button>
          <button type="button" className="secondary" onClick={close}>
            {tx('Cancel', 'Hủy')}
          </button>
        </div>
      </form>
    </section>
  );
}

export function HistoryList({
  list,
  report,
  showNames = false,
}: {
  list: Result[];
  report: Navigate['report'];
  showNames?: boolean;
}) {
  const { view, lang } = useClinic(),
    tx = tr(lang);
  return (
    <div className="entry-list">
      {list.length === 0 && (
        <div className="empty">
          <History />
          <p>{tx('No saved tests yet.', 'Chưa có bài nào được lưu.')}</p>
        </div>
      )}
      {list.map((r) => {
        const person = r.patientId
          ? view.patients.find((p) => p.id === r.patientId)?.name
          : tx('Anonymous', 'Ẩn danh');
        return (
          <button className="entry" key={r.id} data-testid="history-item" onClick={() => report(r)}>
            <TestGlyph id={r.testId} />
            <span>
              <strong>{testInfo(lang, r.testId).title}</strong>
              <small>
                {showNames ? person + ' / ' : ''}
                {resultDate(r.createdAt, lang)}
              </small>
              <small>
                {measured(r)
                  ? qualityName(lang, r)
                  : tx('Unverified 120 FPS', 'Chưa xác minh 120 FPS')}
              </small>
            </span>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}

export function Records({ nav }: { nav: Navigate }) {
  const { lang } = useClinic(),
    tx = tr(lang);
  return (
    <section className="task-page">
      <div className="task-heading">
        <h1>{tx('Records', 'Hồ sơ')}</h1>
        <button data-testid="create" onClick={() => nav.edit()}>
          <UserPlus aria-hidden="true" />
          {tx('New record', 'Tạo hồ sơ')}
        </button>
      </div>
      <CameraLimit lang={lang} />
      <div className="task-panel">
        <PatientList pick={nav.patient} />
      </div>
      <div className="line record-footer">
        <button className="plain helper" data-testid="anonymous" onClick={() => nav.tests(null)}>
          <UserRoundMinus aria-hidden="true" />
          {tx('Anonymous test', 'Kiểm tra ẩn danh')}
          <ArrowRight aria-hidden="true" />
        </button>
        <small>
          <ShieldCheck aria-hidden="true" />
          {tx('Saved in this browser only', 'Chỉ lưu trên trình duyệt này')}
        </small>
      </div>
    </section>
  );
}

export function RecordPage({
  item,
  nav,
  back,
  compare,
}: {
  item: Patient;
  nav: Navigate;
  back: () => void;
  compare: () => void;
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const [confirm, setConfirm] = useState(false);
  const history = view.sessions.filter((r) => r.patientId === item.id);
  return (
    <div className="stack">
      <GoBack lang={lang} onClick={back} label={tx('All records', 'Danh sách hồ sơ')} />
      <div className="line panel-head">
        <div>
          <span className="overline">{tx('Patient record', 'Hồ sơ bệnh nhân')}</span>
          <h1>{item.name}</h1>
        </div>
        <button data-testid="person-tests" onClick={() => nav.tests(item.id)}>
          <Plus />
          {tx('New test', 'Kiểm tra mới')}
        </button>
      </div>
      <div className="clinic-grid">
        <section className="sheet stack">
          <div className="line">
            <h2>{tx('Test history', 'Lịch sử kiểm tra')}</h2>
            <button className="secondary" data-testid="trends" onClick={compare}>
              <Activity />
              {tx('Compare', 'So sánh')}
            </button>
          </div>
          <HistoryList list={history} report={nav.report} />
        </section>
        <aside className="sheet stack">
          <h2>{tx('Details', 'Thông tin')}</h2>
          <dl className="record-summary">
            {[
              [tx('Record ID', 'Mã hồ sơ'), item.externalId],
              [tx('Date of birth', 'Ngày sinh'), item.birthDate],
              [tx('Sex', 'Giới tính'), sexName(lang, item.sex)],
              [tx('Notes', 'Ghi chú'), item.notes],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || '—'}</dd>
              </div>
            ))}
          </dl>
          <div className="action-line">
            <button
              className="secondary"
              data-testid="edit-person"
              onClick={() => nav.edit(item.id)}
            >
              <Pencil />
              {tx('Edit', 'Chỉnh sửa')}
            </button>
            <button
              className="plain danger"
              data-testid="delete-person"
              onClick={() => setConfirm(true)}
            >
              <Trash2 />
              {tx('Delete', 'Xóa')}
            </button>
          </div>
        </aside>
      </div>
      {confirm && (
        <Modal
          lang={lang}
          title={tx('Move record to Deleted?', 'Chuyển hồ sơ vào Đã xóa?')}
          close={() => setConfirm(false)}
        >
          <strong>{item.name}</strong>
          <p>
            {tx(
              'You can restore the record and its results within 30 days.',
              'Bạn có thể khôi phục hồ sơ và các kết quả trong vòng 30 ngày.',
            )}
          </p>
          <button
            className="danger-fill"
            data-testid="confirm-delete"
            disabled={busy}
            onClick={async () => {
              if (await commit({ type: 'delete', id: item.id }, true)) back();
              else setConfirm(false);
            }}
          >
            {tx('Delete record', 'Xóa hồ sơ')}
          </button>
          <button className="secondary" onClick={() => setConfirm(false)}>
            {tx('Cancel', 'Hủy')}
          </button>
        </Modal>
      )}
    </div>
  );
}
