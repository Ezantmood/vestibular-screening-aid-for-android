import { reviewable } from './capture/measurement';
import { useState, useRef, type FormEvent } from 'react';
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
  SearchX,
} from 'lucide-react';
import { daysLeft, searchPatients, deletedPatients, patientFieldError } from '../src/clinic/rules';
import type { Patient, Sex } from '../src/clinic/types';
import { dialogTrigger, TestGlyph, GoBack, Modal, tr, qualityName } from '../web/ui';
import { testInfo } from '../src/clinic/copy';
import { type Result, recordId, type FormFields } from './records';
import { useClinic } from './context';
import { eyeName, sexName, recordedAt } from './strings';

type Navigate = {
  patient: (id: string) => void;
  edit: (id?: string) => void;
  tests: (id: string | null) => void;
  report: (entry: Result, position: HistoryPosition) => void;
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
          {tx('Record ', 'Hồ sơ ')}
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
  create,
}: {
  pick: (id: string, query: string) => void;
  position?: ListPosition;
  selectOnly?: boolean;
  create?: () => void;
}) {
  const { lang, view, commit, busy } = useClinic(),
    tx = tr(lang);
  const [removed, setRemoved] = useState(false);
  const [restored, setRestored] = useState('');
  const [query, setQuery] = useState(position?.query ?? '');
  const [now] = useState(() => Date.now());
  const bin = deletedPatients(view.patients, now);
  const list = removed ? bin : searchPatients(view.patients, query, now);
  const prompt = tx('Search by name or ID', 'Tìm tên hoặc mã');
  return (
    <div className="record-list">
      <div className="record-tools">
        {removed ? (
          <h2>{tx('Recently deleted', 'Đã xóa gần đây')}</h2>
        ) : (
          <label className="search">
            <span aria-hidden="true">{prompt}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              data-testid="search"
              onChange={(e) => setQuery(e.target.value)}
              aria-label={tx('Search records by name or ID', 'Tìm hồ sơ theo tên hoặc mã')}
              placeholder={prompt}
            />
          </label>
        )}
        {!removed && create && (
          <button className="secondary" data-testid="create" onClick={create}>
            <UserPlus aria-hidden="true" />
            {tx('New record', 'Tạo hồ sơ')}
          </button>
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
          {tx('Restored to active records', 'Đã khôi phục vào danh sách hồ sơ')} | {restored}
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
                        'Choose an anonymous trial or create a profile in Records.',
                        'Có thể đo thử ẩn danh hoặc tạo mới trong mục Hồ sơ.',
                      )
                    : tx(
                        'Create a fictional record to keep its results together.',
                        'Tạo hồ sơ giả để xem lại các lần đo cùng nhau.',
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
                setRestored(p.name + ' | ' + (p.externalId || p.birthDate));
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

export type HistoryPosition = ListPosition & { scope: string; reference: string };

function searchText(text: string) {
  return text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function HistoryList({
  list,
  report,
  showNames = false,
  position,
}: {
  list: Result[];
  report: Navigate['report'];
  showNames?: boolean;
  position?: HistoryPosition;
}) {
  const { view, lang } = useClinic(),
    tx = tr(lang);
  const [scope, setScope] = useState(position?.scope ?? 'all');
  const [query, setQuery] = useState(position?.query ?? '');
  const [reference, setReference] = useState(position?.reference ?? '');
  const input = useRef<HTMLInputElement>(null);
  const people = new Map(view.patients.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
  const hasTrials = list.some((r) => r.trial);
  const term = searchText(query);
  const fields = (r: Result) => {
    const patient = r.patientId ? people.get(r.patientId) : null;
    const local = new Date(r.createdAt);
    const day = String(local.getDate()).padStart(2, '0');
    const month = String(local.getMonth() + 1).padStart(2, '0');
    const year = local.getFullYear();
    return searchText(
      [
        testInfo(lang, r.testId).title,
        recordedAt(r.createdAt, lang),
        `${year}-${month}-${day}`,
        `${day}/${month}/${year}`,
        patient?.name,
        patient?.externalId,
        patient?.birthDate,
      ]
        .filter(Boolean)
        .join(' '),
    );
  };
  const matchesCode = (r: Result, value: string) => r.id.slice(-8).toLowerCase() === value;
  const byReference = (value: string, paste = false) => {
    const code = value.trim().toLowerCase();
    if (!/^[a-z0-9-]{8}$/.test(code)) return false;
    // An ordinary eight-letter name still works. Treat a pasted, unknown
    // reference as a filter too, without reflecting it into the input or DOM.
    if (
      !list.some((r) => matchesCode(r, code)) &&
      (!paste || list.some((r) => fields(r).includes(code)))
    )
      return false;
    setQuery('');
    setScope('all');
    setReference(code);
    return true;
  };
  const entries = list.filter((r) => {
    if (r.patientId !== null && !people.has(r.patientId)) return false;
    if (reference && !matchesCode(r, reference)) return false;
    if (term && !fields(r).includes(term)) return false;
    return (
      !hasTrials ||
      scope === 'all' ||
      (scope === 'prior'
        ? !r.trial
        : !!r.trial &&
          (scope === 'trial' ||
            (scope === 'anonymous' ? r.patientId === null : r.patientId !== null)))
    );
  });
  const filter = hasTrials && (showNames || list.some((r) => !r.trial));
  const prompt = tx('Test, date, time or record', 'Bài đo, ngày giờ hoặc hồ sơ');
  return (
    <div className="entry-list history-list">
      {(filter || (showNames && list.length > 0)) && (
        <div className="history-tools">
          {showNames && (
            <label className="search">
              <span aria-hidden="true">{prompt}</span>
              <Search aria-hidden="true" />
              <input
                ref={input}
                type="search"
                maxLength={100}
                autoComplete="off"
                spellCheck={false}
                data-testid="history-search"
                value={query}
                onPaste={(e) => {
                  if (byReference(e.clipboardData.getData('text/plain'), true)) e.preventDefault();
                }}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  if (!byReference(value)) {
                    setReference('');
                    setQuery(value);
                  }
                }}
                aria-label={tx(
                  'Find a test, time or record, or paste a PDF reference',
                  'Tìm theo bài, ngày giờ, hồ sơ hoặc dán mã từ PDF',
                )}
                placeholder={prompt}
              />
            </label>
          )}
          {filter && (
            <select
              data-testid="history-filter"
              aria-label={tx('Show visits', 'Lọc lượt đo')}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="all">{tx('All visits', 'Tất cả lượt')}</option>
              <option value="trial">{tx('Trials', 'Đo thử')}</option>
              {showNames && <option value="anonymous">{tx('Anonymous', 'Ẩn danh')}</option>}
              {showNames && <option value="record">{tx('With record', 'Có hồ sơ')}</option>}
              <option value="prior">{tx('Other visits', 'Lượt khác')}</option>
            </select>
          )}
        </div>
      )}
      {reference && (
        <div className="pdf-filter">
          <span role="status">{tx('Filtering by PDF', 'Đang lọc theo PDF')}</span>
          <button
            type="button"
            data-testid="clear-reference"
            className="plain"
            onClick={() => {
              setReference('');
              input.current?.focus();
            }}
          >
            {tx('Clear filter', 'Xóa bộ lọc')}
          </button>
        </div>
      )}
      {entries.length === 0 && (
        <div className="empty" role="status">
          <History aria-hidden="true" />
          <p>
            {term || reference || scope !== 'all'
              ? tx(
                  'No matching visits on this device.',
                  'Không tìm thấy lượt phù hợp trên máy này.',
                )
              : tx('No saved tests yet.', 'Chưa có bài nào được lưu.')}
          </p>
        </div>
      )}
      {entries.map((r) => {
        const person = r.patientId === null ? null : people.get(r.patientId);
        const available = reviewable(r);
        return (
          <button
            className="entry"
            key={r.id}
            data-testid="history-item"
            data-return-row={position?.selected === r.id || undefined}
            onClick={() =>
              report(r, { selected: r.id, query, reference, scope, top: window.scrollY })
            }
          >
            <TestGlyph id={r.testId} />
            <span>
              <strong>{testInfo(lang, r.testId).title}</strong>
              {showNames && person && (
                <span className="history-person">
                  {person.name} <PatientIdentifiers patient={person} compact />
                </span>
              )}
              <small>{recordedAt(r.createdAt, lang)}</small>
              <small className={available ? 'history-quality' : 'history-unverified'}>
                {available && eyeName(lang, r.mode) + ' | '}
                {available
                  ? r.trial
                    ? r.mapping === 'relative'
                      ? tx('Relative trial', 'Đo thử tương đối')
                      : tx('Trial', 'Đo thử')
                    : qualityName(lang, r)
                  : tx('Unverified | Notes only', 'Chưa xác minh | Chỉ xem ghi chú')}
              </small>
            </span>
            <ChevronRight aria-hidden="true" />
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
  return (
    <section className="task-page trial-home">
      <div className="task-heading">
        <h1>{tx('Records', 'Hồ sơ')}</h1>
        <button className="anonymous-trial" data-testid="anonymous" onClick={() => nav.tests(null)}>
          <UserRoundMinus aria-hidden="true" />
          {tx('Anonymous trial', 'Đo thử ẩn danh')}
        </button>
      </div>
      <div className="task-panel">
        <PatientList pick={select} create={() => nav.edit()} position={position} />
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
  position,
}: {
  position?: HistoryPosition;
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
        <HistoryList list={history} report={nav.report} position={position} />
      </section>
      <button
        className="plain danger delete-record"
        data-testid="delete-person"
        {...dialogTrigger}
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
