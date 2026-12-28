import { reviewable } from './capture/measurement';
import { useState, useRef, useImperativeHandle, type Ref, type FormEvent } from 'react';
import {
  Search,
  ArchiveRestore,
  Trash2,
  UserPlus,
  ChevronRight,
  Pencil,
  UserRound,
  History,
  Activity,
  UserRoundMinus,
  ShieldCheck,
  ArrowRight,
  SearchX,
} from 'lucide-react';
import { daysLeft, searchPatients, deletedPatients, patientFieldError } from '../src/clinic/rules';
import type { Patient, Sex } from '../src/clinic/types';
import { TestGlyph, GoBack, Modal, tr, qualityName } from '../web/ui';
import { resultDate } from '../src/clinic/reportValues';
import { testInfo } from '../src/clinic/copy';
import { type Result, recordId, type FormFields } from './records';
import { useClinic } from './context';
import { eyeName, sexName } from './strings';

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

export type ListPosition = { query: string; selected: string; top: number };
export function PatientList({
  pick,
  position,
  selectOnly = false,
  focusSearch,
}: {
  pick: (id: string, query: string) => void;
  position?: ListPosition;
  selectOnly?: boolean;
  focusSearch?: Ref<() => void>;
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const [removed, setRemoved] = useState(false);
  const [restored, setRestored] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(
    focusSearch,
    () => () => {
      setRemoved(false);
      setRestored('');
      requestAnimationFrame(() => input.current?.focus());
    },
    [],
  );
  const [query, setQuery] = useState(position?.query ?? '');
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
              ref={input}
              value={query}
              data-testid="search"
              onChange={(e) => setQuery(e.target.value)}
              aria-label={tx('Search records by name or ID', 'Tìm hồ sơ theo tên hoặc mã')}
              placeholder={tx('Search by name or ID', 'Tìm tên hoặc mã')}
            />
          </label>
        )}
        {!selectOnly && (
          <button
            className="plain"
            data-testid="trash"
            onClick={() => {
              setRemoved(!removed);
              setRestored('');
            }}
          >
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
      {removed && restored && (
        <p role="status" className="restore-success">
          {tx('Restored to active records', 'Đã khôi phục vào danh sách hồ sơ')} — {restored}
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
            data-return-row={position?.selected === p.id || undefined}
            className="entry"
            disabled={busy}
            onClick={async () => {
              if (!removed) return pick(p.id, query);
              if (await commit({ type: 'restore', id: p.id }, true)) {
                setRestored(p.name + ' · ' + (p.externalId || p.birthDate));
              }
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
  const { lang, busy, commit, view } = useClinic(),
    tx = tr(lang);
  const [form, setForm] = useState<FormFields>({
    name: item?.name ?? '',
    birthDate: item?.birthDate ?? '',
    sex: item?.sex ?? 'unspecified',
    externalId: item?.externalId ?? '',
    notes: item?.notes ?? '',
  });
  type Field = 'name' | 'birthDate' | 'externalId';
  const [error, setError] = useState<Field | null>(null);
  const sameName =
    form.name.trim() &&
    view.patients.some(
      (p) =>
        !p.deletedAt &&
        p.id !== item?.id &&
        p.name.toLowerCase() === form.name.normalize('NFC').trim().toLowerCase(),
    );
  const update = (key: Field, value: string) => {
    setForm({ ...form, [key]: value });
    if (error === key) setError(null);
  };
  const fieldProps = (field: Field) => ({
    name: field,
    'aria-invalid': error === field || undefined,
    'aria-describedby':
      error === field ? 'field-error' : field === 'name' && sameName ? 'name-match' : undefined,
  });
  const fieldError = (field: Field) =>
    error === field && (
      <span role="alert" id="field-error" className="field-error">
        {field === 'name'
          ? tx('Enter a name.', 'Nhập họ tên.')
          : field === 'birthDate'
            ? tx('Choose a valid birth date, up to today.', 'Chọn ngày sinh hợp lệ, đến hôm nay.')
            : tx(
                'ID already in use. Check active and deleted records or use a different ID.',
                'Mã đã được dùng. Kiểm tra cả mục Đã xóa hoặc nhập mã khác.',
              )}
      </span>
    );
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = form.externalId.normalize('NFC').trim().toLowerCase();
    const duplicate =
      code &&
      view.patients.some(
        (p) =>
          p.id !== item?.id &&
          p.ownerUid === (item?.ownerUid ?? view.profile.uid) &&
          p.externalId.toLowerCase() === code,
      );
    const invalid = patientFieldError(form, Date.now()) ?? (duplicate ? 'externalId' : null);
    if (invalid) {
      setError(invalid);
      e.currentTarget.querySelector<HTMLInputElement>('[name="' + invalid + '"]')?.focus();
      return;
    }
    const id = item?.id ?? recordId();
    setError(null);
    if (await commit({ type: 'patient', id, fields: form, create: !item }, true)) saved(id);
  };
  return (
    <section className="narrow stack">
      <GoBack lang={lang} onClick={close} label={tx('Back', 'Quay lại')} />
      <h1>{item ? tx('Edit record', 'Chỉnh sửa hồ sơ') : tx('New record', 'Tạo hồ sơ')}</h1>
      {item && (
        <p className="editing-name">
          {item.name} <PatientIdentifiers patient={item} />
        </p>
      )}
      <form noValidate onSubmit={save} method="post" className="sheet stack record-editor">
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
            {...fieldProps('name')}
            onChange={(e) => update('name', e.target.value)}
          />
          {fieldError('name')}
          {sameName && (
            <small className="match-hint" id="name-match" role="status">
              {tx(
                'Another record has this name. Check the date of birth and ID.',
                'Đã có hồ sơ trùng tên. Đối chiếu ngày sinh và mã hồ sơ.',
              )}
            </small>
          )}
        </label>
        <div className="form-grid">
          <label>
            {tx('Date of birth', 'Ngày sinh')}
            <input
              data-testid="birth"
              type="date"
              required
              value={form.birthDate}
              {...fieldProps('birthDate')}
              onChange={(e) => update('birthDate', e.target.value)}
            />
            {fieldError('birthDate')}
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
            {...fieldProps('externalId')}
            onChange={(e) => update('externalId', e.target.value)}
          />
          {fieldError('externalId')}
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
  const [scope, setScope] = useState('all');
  const [searchId, setSearchId] = useState('');
  const hasTrials = list.some((r) => r.trial);
  const term = showNames && hasTrials ? searchId.trim().toLowerCase() : '';
  const entries = list
    .filter((r) => !term || (r.trial && r.id.slice(-8).toLowerCase().includes(term)))
    .filter(
      (r) =>
        !hasTrials ||
        scope === 'all' ||
        (scope === 'prior'
          ? !r.trial
          : r.trial &&
            (scope === 'trial' ||
              (scope === 'anonymous' ? r.patientId === null : r.patientId !== null))),
    );
  return (
    <div className="entry-list">
      {hasTrials && (showNames || list.some((r) => !r.trial)) && (
        <label className="history-filter">
          {tx('Show', 'Hiển thị')}
          <select
            data-testid="history-filter"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="all">{tx('All visits', 'Tất cả lượt')}</option>
            <option value="trial">{tx('Trials', 'Thử nghiệm')}</option>
            {showNames && (
              <option value="anonymous">{tx('Anonymous trials', 'Đo thử ẩn danh')}</option>
            )}
            {showNames && (
              <option value="record">{tx('Trials with a record', 'Đo thử có hồ sơ')}</option>
            )}
            <option value="prior">{tx('Other recordings', 'Lượt ghi khác')}</option>
          </select>
        </label>
      )}
      {hasTrials && showNames && (
        <input
          type="search"
          maxLength={8}
          autoComplete="off"
          data-testid="history-id"
          value={searchId}
          onChange={(e) => setSearchId(e.target.value)}
          aria-label={tx('Find by trial ID', 'Tìm theo mã lượt thử')}
          placeholder={tx('Find by trial ID', 'Tìm theo mã lượt thử')}
        />
      )}
      {entries.length === 0 && (
        <div className="empty">
          <History />
          <p>
            {term
              ? tx('No matching trials.', 'Không tìm thấy lượt thử phù hợp.')
              : tx('No saved tests yet.', 'Chưa có bài nào được lưu.')}
          </p>
        </div>
      )}
      {entries.map((r) => {
        const person =
          r.patientId === null
            ? null
            : view.patients.find((p) => p.id === r.patientId && !p.deletedAt);
        if (r.patientId !== null && !person) return null;
        const verified = reviewable(r);
        return (
          <button className="entry" key={r.id} data-testid="history-item" onClick={() => report(r)}>
            <TestGlyph id={r.testId} />
            <span>
              <strong>{testInfo(lang, r.testId).title}</strong>
              {showNames && (
                <span className="history-person">
                  {person ? (
                    <>
                      {person.name} <PatientIdentifiers patient={person} compact />
                    </>
                  ) : (
                    tx('Anonymous', 'Ẩn danh')
                  )}
                </span>
              )}
              <small>
                {resultDate(r.createdAt, lang)}
                {verified && ' · ' + eyeName(lang, r.mode)}
              </small>
              <small className={verified ? 'history-quality' : 'history-unverified'}>
                {verified
                  ? r.trial
                    ? tx('Experimental', 'Thử nghiệm') + ' · ' + r.id.slice(-8)
                    : qualityName(lang, r)
                  : tx(
                      'Unverified 120 FPS · Notes only',
                      'Chưa xác minh 120 FPS · Chỉ xem ghi chú',
                    )}
              </small>
            </span>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}

export function Records({
  nav,
  position,
  select,
}: {
  nav: Navigate;
  position?: ListPosition;
  select: (id: string, query: string) => void;
}) {
  const { lang } = useClinic(),
    tx = tr(lang);
  const focusSearch = useRef<() => void>(null);
  return (
    <section className="task-page trial-home">
      <div className="trial-actions">
        <button className="find-record" onClick={() => focusSearch.current?.()}>
          <Search aria-hidden="true" />
          <span>
            {tx('Find records', 'Tìm hồ sơ')}
            <small>{tx('Fictional records and history', 'Hồ sơ giả và lịch sử đo')}</small>
          </span>
          <ArrowRight aria-hidden="true" />
        </button>
        <button className="anonymous-trial" data-testid="anonymous" onClick={() => nav.tests(null)}>
          <UserRoundMinus aria-hidden="true" />
          <span>
            {tx('Anonymous trial', 'Đo thử ẩn danh')}
            <small>
              {tx('Real camera, no record needed', 'Dùng camera thật, không cần hồ sơ')}
            </small>
          </span>
          <ArrowRight aria-hidden="true" />
        </button>
      </div>
      <div className="task-panel">
        <div className="task-heading">
          <h1>{tx('Records', 'Hồ sơ')}</h1>
          <button className="secondary" data-testid="create" onClick={() => nav.edit()}>
            <UserPlus aria-hidden="true" />
            {tx('New record', 'Tạo hồ sơ')}
          </button>
        </div>
        <PatientList pick={select} focusSearch={focusSearch} position={position} />
      </div>
      <div className="line record-footer">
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
    <section className="narrow stack record-profile">
      <GoBack lang={lang} onClick={back} label={tx('All records', 'Danh sách hồ sơ')} />
      <div className="task-heading">
        <div>
          <h1>{item.name}</h1>
          <PatientIdentifiers patient={item} />
        </div>
        <button data-testid="person-tests" onClick={() => nav.tests(item.id)}>
          <Activity aria-hidden="true" />
          {tx('New test', 'Kiểm tra mới')}
        </button>
      </div>
      <article className="sheet stack">
        <div className="line">
          <h2>{tx('Record details', 'Thông tin hồ sơ')}</h2>
          <button className="plain" data-testid="edit-person" onClick={() => nav.edit(item.id)}>
            <Pencil aria-hidden="true" />
            {tx('Edit', 'Chỉnh sửa')}
          </button>
        </div>
        <dl className="record-summary profile-details">
          <div>
            <dt>{tx('Sex', 'Giới tính')}</dt>
            <dd>{sexName(lang, item.sex)}</dd>
          </div>
          <div>
            <dt>{tx('Notes', 'Ghi chú')}</dt>
            <dd>{item.notes || tx('No notes', 'Chưa có ghi chú')}</dd>
          </div>
        </dl>
      </article>
      <section className="sheet stack">
        <div className="line">
          <h2>{tx('Test history', 'Lịch sử kiểm tra')}</h2>
          <button className="secondary" data-testid="trends" onClick={compare}>
            <History aria-hidden="true" />
            {tx('Compare', 'So sánh')}
          </button>
        </div>
        <HistoryList list={history} report={nav.report} />
      </section>
      <button
        className="plain danger delete-record"
        data-testid="delete-person"
        onClick={() => setConfirm(true)}
      >
        <Trash2 aria-hidden="true" />
        {tx('Delete record', 'Xóa hồ sơ')}
      </button>
      {confirm && (
        <Modal
          lang={lang}
          title={tx('Move record to Deleted?', 'Chuyển hồ sơ vào Đã xóa?')}
          close={() => setConfirm(false)}
        >
          <div className="editing-name">
            <strong>{item.name}</strong>
            <PatientIdentifiers patient={item} />
          </div>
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
    </section>
  );
}
