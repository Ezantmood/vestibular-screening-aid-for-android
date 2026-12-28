import { measured } from './capture/measurement';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, RotateCcw, Save } from 'lucide-react';
import type { Patient, ClinicTestId } from '../src/clinic/types';
import { keepPrevious } from '../src/clinic/battery';
import { testInfo } from '../src/clinic/copy';
import { parseNpcCm } from '../src/clinic/protocols';
import { useClinic } from './context';
import { tr, GoBack, Details, Modal, qualityName } from '../web/ui';
import { recordId, type Result, type TrialDraft } from './records';
import { LabExport, TechnicalResult } from './Reports';
import { Replay, type ReplayData } from './capture/Replay';
import { errorCopy } from './capture/copy';
import { PatientIdentifiers } from './Patients';
import { CameraVisit } from './capture/CameraVisit';
import type { LiveFailure } from './capture/liveStream';
import { noteRuler } from './capture/analyse';

export type FlowProps = {
  initial?: TrialDraft;
  plan: ClinicTestId[];
  patient: Patient | null;
  cancel: () => void;
  done: () => void;
};
type Step = 'intro' | 'camera' | 'result' | 'summary';

export function TestFlow({ plan, patient, cancel, done, initial }: FlowProps) {
  const { lang, commit, busy, who } = useClinic(),
    tx = tr(lang);
  const battery = plan.length > 1;
  const [draftId] = useState(() => initial?.id ?? recordId());
  const batteryId = battery ? draftId : undefined;
  const [step, go] = useState<Step>(initial ? (battery ? 'summary' : 'result') : 'intro');
  const [selected, setSelected] = useState(plan[0]);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [entries, setEntries] = useState<Result[]>(initial?.entries ?? []);
  const [skipped, skip] = useState<ClinicTestId[]>(initial?.skipped ?? []);
  const [problem, error] = useState<LiveFailure>();
  const [exit, askExit] = useState(false);
  const [kept, setKept] = useState(false);
  const [video, setVideo] = useState<ReplayData | null>(null);
  const [unavailable, showUnavailable] = useState(false);
  const [ruler, setRuler] = useState(initial?.entries[0]?.npcCm?.toString() ?? '');
  const saving = useRef(false);
  const current = entries.find((r) => r.testId === selected);
  const remaining = plan.find(
    (id) => !skipped.includes(id) && !entries.some((r) => r.testId === id),
  );
  const legacy = entries.some((entry) => !measured(entry));
  const npc = current?.testId === 'npc' && measured(current);
  const missing = npc && (current.npcCm === null || parseNpcCm(ruler) !== current.npcCm);
  const patientId = patient?.id ?? null;
  const checkpoint = JSON.stringify([
    skipped,
    entries.map((r) => [r.id, r.clinicianNote, r.npcCm]),
  ]);
  const [saved, setSaved] = useState(initial ? checkpoint : '');
  const [failed, setFailed] = useState('');
  const pending = !legacy && checkpoint !== saved && entries.length > 0;
  const [writtenIds, setWrittenIds] = useState<string[]>(
    () => initial?.entries.map((r) => r.id) ?? [],
  );
  const justCaptured = entries.some((r) => !writtenIds.includes(r.id));
  useEffect(() => {
    if (!pending || failed === checkpoint || busy || saving.current || step === 'camera') return;
    const timer = setTimeout(
      () => {
        if (saving.current) return;
        void commit({
          type: 'checkpoint',
          value: { id: draftId, patientId, plan, entries, skipped },
        }).then((ok) => {
          if (ok) {
            setWrittenIds(entries.map((r) => r.id));
            setSaved(checkpoint);
            setFailed('');
          } else setFailed(checkpoint);
        });
      },
      justCaptured ? 0 : 500,
    );
    return () => clearTimeout(timer);
  }, [
    pending,
    failed,
    checkpoint,
    commit,
    draftId,
    patientId,
    plan,
    entries,
    skipped,
    busy,
    justCaptured,
    step,
  ]);
  const label = patient?.name ?? tx('Anonymous', 'Ẩn danh');
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  }, [step, selected]);
  useEffect(() => {
    if (!video) return;
    const remove = () => setVideo(null);
    const hidden = () => {
      if (document.hidden) remove();
    };
    const timer = setTimeout(remove, 120000);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', remove);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', remove);
    };
  }, [video]);
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!saving.current && pending) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  const update = (item: Result) => {
    setEntries((old) =>
      plan.flatMap((id) => (id === item.testId ? item : old.filter((r) => r.testId === id))),
    );
  };
  const intro = (id: ClinicTestId) => {
    setVideo(null);
    setSelected(id);
    setKept(false);
    error(undefined);
    go('intro');
  };
  function skipTest() {
    setVideo(null);
    if (!skipped.includes(selected)) skip((old) => [...old, selected]);
    const next = plan.find(
      (id) => id !== selected && !skipped.includes(id) && !entries.some((r) => r.testId === id),
    );
    if (next) intro(next);
    else go('summary');
  }
  function summary() {
    setKept(false);
    setVideo(null);
    go('summary');
  }
  function leave() {
    setVideo(null);
    if (entries.length) askExit(true);
    else cancel();
  }
  async function save() {
    if (legacy || busy || missing || saving.current || !entries.length || remaining) return;
    saving.current = true;
    setVideo(null);
    try {
      if (await commit({ type: 'results', entries, draftId }, true)) done();
    } finally {
      saving.current = false;
    }
  }
  if (legacy)
    return (
      <main className="wrap workspace exam narrow stack">
        <GoBack lang={lang} onClick={cancel} label={tx('Back', 'Quay lại')} />
        <h1>{tx('Previous draft', 'Bản nháp trước đây')}</h1>
        <div className="editing-name">
          {label}
          {patient && <PatientIdentifiers patient={patient} compact />}
        </div>
        <p className="notice" role="status">
          {tx(
            'This draft includes an unverified recording. Keep the original notes here and start a new session for measurement.',
            'Bản nháp có lượt chưa xác minh. Ghi chú cũ vẫn được giữ. Hãy mở phiên mới để đo.',
          )}
        </p>
        {entries.map((entry) => (
          <article className="sheet stack" key={entry.id}>
            <TechnicalResult entry={entry} />
            <p>{entry.clinicianNote}</p>
          </article>
        ))}
      </main>
    );
  if (step === 'camera')
    return (
      <CameraVisit
        test={selected}
        patient={patient}
        batteryId={batteryId}
        facing={facing}
        back={(reason) => {
          error(reason);
          go('intro');
        }}
        done={(item, clip, wanted) => {
          if (
            !measured(item) ||
            item.ownerUid !== who.uid ||
            item.testId !== selected ||
            item.patientId !== patientId ||
            item.batteryId !== batteryId
          ) {
            setVideo(null);
            error('rate');
            go('intro');
            return;
          }
          skip((old) => old.filter((id) => id !== selected));
          if (
            current &&
            (keepPrevious(current, item) ||
              (current.quality !== 'POOR_DATA' && item.quality === 'POOR_DATA'))
          ) {
            setKept(true);
            setVideo(null);
            showUnavailable(false);
            setRuler(current.npcCm?.toString() ?? '');
            go('result');
            return;
          }
          update({ ...item, clinicianNote: current?.clinicianNote ?? '' });
          setVideo(clip);
          showUnavailable(wanted && !clip);
          setRuler('');
          go('result');
        }}
      />
    );
  return (
    <main
      tabIndex={-1}
      className={'wrap workspace exam' + (step === 'intro' ? ' capture-intro' : '')}
    >
      <div className="lab-meta">
        <span>{tx('Technical preview', 'Bản thử kỹ thuật')}</span>
        {entries.length > 0 && (
          <span id="draft-state" role="status" data-testid="checkpoint">
            {!pending ? (
              tx('Draft saved here for 24 hours', 'Đã lưu nháp tại máy trong 24 giờ')
            ) : failed === checkpoint ? (
              <button className="plain" onClick={() => setFailed('')}>
                {tx('Draft failed. Retry', 'Lưu nháp lỗi. Thử lại')}
              </button>
            ) : (
              tx('Saving draft…', 'Đang lưu nháp…')
            )}
          </span>
        )}
        <strong data-testid="visit-patient">
          {label}
          {patient && <PatientIdentifiers patient={patient} compact />}
        </strong>
      </div>
      {step === 'intro' && (
        <>
          {problem && (
            <p className="notice" role="alert" data-testid="camera-error">
              {errorCopy(lang, problem)}
              {current &&
                ' ' +
                  tx(
                    'Your prior result and note are unchanged.',
                    'Kết quả và ghi chú cũ vẫn được giữ.',
                  )}
            </p>
          )}
          <Details
            lang={lang}
            id={selected}
            number={battery ? plan.indexOf(selected) + 1 + ' / ' + plan.length : undefined}
            simulation={false}
            back={
              current && !battery
                ? () => {
                    setRuler(current.npcCm?.toString() ?? '');
                    go('result');
                  }
                : entries.length || skipped.length
                  ? summary
                  : leave
            }
            start={() => {
              error(undefined);
              go('camera');
            }}
          >
            <label>
              {tx('Preferred camera', 'Camera ưu tiên')}
              <select
                data-testid="facing"
                value={facing}
                onChange={(e) =>
                  setFacing(e.currentTarget.value === 'user' ? 'user' : 'environment')
                }
              >
                <option value="user">{tx('Front or webcam', 'Phía trước hoặc webcam')}</option>
                <option value="environment">{tx('Rear', 'Phía sau')}</option>
              </select>
            </label>
            <small id="camera-consent">
              {tx(
                'Use a fictional record. Confirm the tester agrees before opening the camera. Video stays on this device. No audio. Stop if uncomfortable.',
                'Dùng hồ sơ giả. Xác nhận người thử đồng ý trước khi mở camera. Hình ảnh xử lý trên máy, không thu âm. Dừng nếu khó chịu.',
              )}
            </small>
            <p className="setup-requirement">
              {tx(
                'Without verified 120 FPS, only alignment and technical checks are available.',
                'Chưa xác minh đủ 120 FPS thực nhận thì chỉ được căn mắt và kiểm tra kỹ thuật.',
              )}
            </p>
          </Details>
          <div className="action-line">
            <a
              href="https://vestibular-review.little-crater.workers.dev/"
              target="_blank"
              rel="noreferrer"
            >
              {tx(
                'Simulation without a camera (code required)',
                'Mô phỏng không dùng camera (cần mã)',
              )}
            </a>
            {battery && !current && !skipped.includes(selected) && (
              <button className="plain" data-testid="skip-test" onClick={skipTest}>
                {tx('Skip this test', 'Bỏ qua bài này')}
              </button>
            )}
            {(entries.length > 0 || skipped.length > 0) && (
              <button className="plain" onClick={leave}>
                {tx('End session', 'Kết thúc lượt')}
              </button>
            )}
          </div>
        </>
      )}
      {step === 'result' && current && (
        <section className="narrow stack">
          <GoBack
            lang={lang}
            onClick={battery ? summary : leave}
            label={battery ? tx('Review set', 'Xem bộ bài') : tx('End session', 'Kết thúc lượt')}
          />
          {kept && (
            <p role="alert" className="notice" data-testid="kept-previous">
              {tx(
                'The retake lacked usable data. Your earlier result and note are shown below.',
                'Lượt đo lại không đủ dữ liệu. Kết quả và ghi chú cũ được giữ nguyên bên dưới.',
              )}
            </p>
          )}
          {video && <Replay data={video} lang={lang} remove={() => setVideo(null)} />}
          {unavailable && (
            <p role="alert">
              {tx('No video was available for replay.', 'Không có video để xem lại.')}
            </p>
          )}
          <section className="sheet stack">
            {npc && (
              <div className="npc-form">
                <label>
                  {tx('Ruler reading (cm)', 'Số đo thước (cm)')}
                  <input
                    data-testid="ruler"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={8}
                    value={ruler}
                    onChange={(e) => setRuler(e.currentTarget.value)}
                  />
                </label>
                <button
                  type="button"
                  data-testid="apply-ruler"
                  disabled={parseNpcCm(ruler) === null || !missing}
                  onClick={() => update(noteRuler(current, ruler))}
                >
                  <Check />
                  {tx('Apply', 'Áp dụng')}
                </button>
                <small>
                  {tx(
                    'Enter the manual reading from 0 to 40 cm. The camera does not measure distance.',
                    'Nhập số đo thủ công từ 0 đến 40 cm. Camera không đo khoảng cách.',
                  )}
                </small>
              </div>
            )}
            <TechnicalResult entry={current} />
            <label>
              {tx('Notes for this test', 'Ghi chú cho bài này')}
              <textarea
                maxLength={2000}
                rows={3}
                data-testid="trial-note"
                value={current.clinicianNote}
                onChange={(e) => update({ ...current, clinicianNote: e.currentTarget.value })}
              />
            </label>
            <div className="action-line">
              <button
                className="secondary"
                data-testid="retake-live"
                onClick={() => intro(selected)}
                disabled={busy}
              >
                <RotateCcw />
                {tx('Retake', 'Làm lại')}
              </button>
              {battery ? (
                <button
                  data-testid="next-live"
                  disabled={busy}
                  onClick={() => (remaining ? intro(remaining) : summary())}
                >
                  {remaining ? tx('Next test', 'Bài tiếp theo') : tx('Review set', 'Xem bộ bài')}
                  <ArrowRight />
                </button>
              ) : (
                <button
                  data-testid="save-live"
                  disabled={busy || missing}
                  onClick={() => void save()}
                >
                  <Save />
                  {tx('Save result', 'Lưu kết quả')}
                </button>
              )}
            </div>
            {!battery && !missing && (
              <LabExport
                key={current.id + '-' + current.npcCm + '-' + current.clinicianNote}
                entries={entries}
                draftPending={pending}
              />
            )}
          </section>
        </section>
      )}
      {step === 'summary' && (
        <section className="narrow stack">
          <GoBack lang={lang} label={tx('End session', 'Kết thúc lượt')} onClick={leave} />
          <h1>{tx('Session review', 'Xem lại phiên')}</h1>
          <p>
            {tx(
              'Only completed trials are included in the report. Retaking replaces the selected trial.',
              'Báo cáo chỉ gồm các bài đã thực hiện. Lượt làm lại thay thế bài đã chọn.',
            )}
          </p>
          <div className="sheet entry-list">
            {plan.map((id) => {
              const item = entries.find((e) => e.testId === id);
              return (
                <button
                  key={id}
                  className="entry"
                  data-testid={'slot-' + id}
                  onClick={() => {
                    if (item) {
                      setSelected(id);
                      setRuler(item.npcCm === null ? '' : String(item.npcCm));
                      showUnavailable(false);
                      go('result');
                    } else intro(id);
                  }}
                >
                  <span>{testInfo(lang, id).title}</span>
                  <small>
                    {item
                      ? qualityName(lang, item)
                      : skipped.includes(id)
                        ? tx('Skipped', 'Bỏ qua')
                        : tx('Not started', 'Chưa thực hiện')}
                  </small>
                  <ArrowRight />
                </button>
              );
            })}
          </div>
          {remaining ? (
            <button data-testid="resume-live" onClick={() => intro(remaining)}>
              {tx('Continue set', 'Tiếp tục bộ bài')}
              <ArrowRight />
            </button>
          ) : (
            entries.length > 0 &&
            !missing && (
              <>
                <button data-testid="save-live" disabled={busy} onClick={() => void save()}>
                  <Save />
                  {tx('Save', 'Lưu')} {entries.length}/{plan.length}
                </button>
                <LabExport entries={entries} draftPending={pending} />
              </>
            )
          )}
        </section>
      )}
      {exit && (
        <Modal
          lang={lang}
          title={tx('Discard unsaved results?', 'Bỏ kết quả chưa lưu?')}
          close={() => askExit(false)}
        >
          <p>
            {tx(
              'Discarding removes the draft from this browser. You can also keep the encrypted draft for up to 24 hours.',
              'Bỏ kết quả sẽ xóa bản nháp khỏi trình duyệt. Có thể giữ nháp mã hóa tối đa 24 giờ.',
            )}
          </p>
          <div className="action-line">
            <button
              className="danger-fill"
              data-testid="discard-trial"
              disabled={busy}
              onClick={async () => {
                if (saving.current) return;
                saving.current = true;
                try {
                  if (await commit({ type: 'discard', id: draftId })) cancel();
                } finally {
                  saving.current = false;
                }
              }}
            >
              {tx('Discard', 'Bỏ kết quả')}
            </button>
            <button data-testid="keep-draft" disabled={busy || pending} onClick={cancel}>
              {tx('Keep draft', 'Giữ nháp')}
            </button>
            <button className="secondary" onClick={() => askExit(false)}>
              {tx('Keep reviewing', 'Xem tiếp')}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
