import { reviewable } from './capture/measurement';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Download, Play, RotateCcw, Save } from 'lucide-react';
import type { Patient, ClinicTestId } from '../src/clinic/types';
import { keepPrevious } from '../src/clinic/battery';
import { testInfo } from '../src/clinic/copy';
import { parseNpcCm } from '../src/clinic/protocols';
import { useClinic } from './context';
import { dialogTrigger, tr, GoBack, Details, Modal, qualityName } from '../web/ui';
import { recordId, type Result, type TrialDraft } from './records';
import { needsRetake, TechnicalResult } from './Reports';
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
  done: (downloadIds?: string[]) => void;
};
type Step = 'intro' | 'camera' | 'result' | 'summary';

export function TestFlow({ plan, patient, cancel, done, initial }: FlowProps) {
  const { lang, commit, busy, who } = useClinic(),
    tx = tr(lang);
  const battery = plan.length > 1;
  const [attemptId, setAttemptId] = useState(() => recordId());
  const [draftId] = useState(() => initial?.id ?? recordId());
  const batteryId = battery ? draftId : undefined;
  const [sessionActive, keepSession] = useState(false);
  const [step, go] = useState<Step>(initial ? (battery ? 'summary' : 'result') : 'intro');
  const [selected, setSelected] = useState(plan[0]);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [entries, setEntries] = useState<Result[]>(initial?.entries ?? []);
  const [skipped, skip] = useState<ClinicTestId[]>(initial?.skipped ?? []);
  const [problem, error] = useState<LiveFailure>();
  const [sessionEnd, setSessionEnd] = useState<LiveFailure>();
  const [exit, askExit] = useState(false);
  const [kept, setKept] = useState<Partial<Record<ClinicTestId, 'stopped' | 'insufficient'>>>({});
  const [video, setVideo] = useState<ReplayData | null>(null);
  const [showReplay, setShowReplay] = useState(false);
  const [unavailable, showUnavailable] = useState(false);
  const [ruler, setRuler] = useState(initial?.entries[0]?.npcCm?.toString() ?? '');
  const saving = useRef(false);
  const [finishing, setFinishing] = useState(false);
  const current = entries.find((r) => r.testId === selected);
  const remaining = plan.find(
    (id) => !skipped.includes(id) && !entries.some((r) => r.testId === id),
  );
  const legacy = entries.some((entry) => !reviewable(entry));
  const npc = current?.testId === 'npc' && reviewable(current);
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
    setAttemptId(recordId());
    setShowReplay(false);
    setVideo(null);
    setSelected(id);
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
    else summary();
  }
  function summary() {
    setVideo(null);
    go('summary');
  }
  function leave() {
    keepSession(false);
    if (saving.current) return;
    setVideo(null);
    if (entries.length) askExit(true);
    else cancel();
  }
  const retryFirst = current && needsRetake(current) && !battery;
  const blocked = busy || missing || (justCaptured && pending && !failed);
  async function save(withPdf: boolean) {
    if (legacy || blocked || saving.current || !entries.length || remaining) return;
    keepSession(false);
    saving.current = true;
    setFinishing(true);
    try {
      if (await commit({ type: 'results', entries, draftId }, true)) {
        done(withPdf ? entries.map((entry) => entry.id) : undefined);
      }
    } finally {
      saving.current = false;
      setFinishing(false);
    }
  }
  const saveActions = (
    <>
      <button
        className={retryFirst ? 'secondary' : undefined}
        data-testid="save-live"
        disabled={blocked}
        onClick={() => void save(false)}
      >
        <Save aria-hidden="true" />
        {retryFirst ? tx('Save only', 'Chỉ lưu') : tx('Save result', 'Lưu kết quả')}
        {battery && ' (' + entries.length + '/' + plan.length + ')'}
      </button>
      <button
        className="secondary"
        data-testid="save-pdf"
        disabled={blocked}
        onClick={() => void save(true)}
      >
        <Download aria-hidden="true" />
        {tx('Save and download PDF', 'Lưu và tải PDF')}
      </button>
    </>
  );
  const retake = (
    <button
      className={retryFirst ? undefined : 'secondary'}
      data-testid="retake-live"
      onClick={() => intro(selected)}
      disabled={busy}
    >
      <RotateCcw aria-hidden="true" />
      {tx('Retake', 'Làm lại')}
    </button>
  );
  const identity = patient && (
    <strong data-testid="visit-patient">
      {patient.name}
      <PatientIdentifiers patient={patient} compact />
    </strong>
  );
  if (legacy)
    return (
      <main className="wrap workspace exam narrow stack">
        <GoBack lang={lang} onClick={cancel} label={tx('Back', 'Quay lại')} />
        <h1>{tx('Previous draft', 'Bản nháp trước đây')}</h1>
        {identity}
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
  return (
    <>
      {(step === 'camera' || sessionActive) && (
        <CameraVisit
          parked={step !== 'camera'}
          test={selected}
          attemptId={attemptId}
          patient={patient}
          batteryId={batteryId}
          facing={facing}
          back={(reason) => {
            keepSession(false);
            if (step !== 'camera') {
              setSessionEnd(reason);
              return;
            }
            if (current && reason) setKept((old) => ({ ...old, [selected]: 'stopped' }));
            error(reason);
            go('intro');
          }}
          done={(item, clip, wanted, keepCamera) => {
            if (
              item.id !== attemptId ||
              !reviewable(item) ||
              entries.some((e) => e.trial !== item.trial) ||
              item.ownerUid !== who.uid ||
              item.testId !== selected ||
              item.patientId !== patientId ||
              item.batteryId !== batteryId
            ) {
              keepSession(false);
              setVideo(null);
              if (current) setKept((old) => ({ ...old, [selected]: 'insufficient' }));
              error('rate');
              go('intro');
              return;
            }
            keepSession(keepCamera);
            skip((old) => old.filter((id) => id !== selected));
            if (
              current &&
              (keepPrevious(current, item) ||
                (current.quality !== 'POOR_DATA' && item.quality === 'POOR_DATA'))
            ) {
              setKept((old) => ({ ...old, [selected]: 'insufficient' }));
              setVideo(null);
              showUnavailable(false);
              setRuler(current.npcCm?.toString() ?? '');
              go('result');
              return;
            }
            setKept((old) => ({ ...old, [selected]: undefined }));
            update({ ...item, clinicianNote: current?.clinicianNote ?? '' });
            setVideo(clip);
            showUnavailable(wanted && !clip);
            setRuler('');
            go('result');
          }}
        />
      )}
      {step !== 'camera' && (
        <main
          tabIndex={-1}
          className={'wrap workspace exam' + (step === 'intro' ? ' capture-intro' : '')}
        >
          <div className="lab-meta">
            <span>{tx('Trial | No clinical use', 'Đo thử | Không dùng để chẩn đoán')}</span>
            {identity}
            {entries.length > 0 && (
              <span id="draft-state" role="status" data-testid="checkpoint">
                {!pending ? (
                  tx('Draft saved for 24 hours', 'Đã lưu nháp 24 giờ')
                ) : failed === checkpoint ? (
                  <button className="plain" onClick={() => setFailed('')}>
                    {tx('Draft failed. Retry', 'Lưu nháp lỗi. Thử lại')}
                  </button>
                ) : (
                  tx('Saving draft…', 'Đang lưu nháp…')
                )}
              </span>
            )}
          </div>
          {sessionEnd && !sessionActive && (
            <p className="notice" role="status" data-testid="session-ended">
              {sessionEnd === 'multiple'
                ? tx(
                    'Camera closed because another face was detected.',
                    'Camera đã đóng vì phát hiện thêm khuôn mặt.',
                  )
                : sessionEnd === 'alignment'
                  ? tx(
                      'Camera closed because alignment expired.',
                      'Camera đã đóng vì hiệu chỉnh hết hạn.',
                    )
                  : tx(
                      'Camera interrupted. Check alignment again before recording.',
                      'Camera bị gián đoạn. Cần căn mắt lại trước khi đo.',
                    )}{' '}
              {tx('Completed trials are still available.', 'Các bài đã đo vẫn được giữ.')}
            </p>
          )}
          {sessionActive && (
            <section className="session-camera" data-testid="session-camera">
              <span>{tx('Camera on | Not recording', 'Camera đang mở | Không ghi hình')}</span>
              <button
                type="button"
                className="plain"
                onClick={() => keepSession(false)}
                data-testid="end-camera"
              >
                {tx('Close camera', 'Đóng camera')}
              </button>
            </section>
          )}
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
                  setSessionEnd(undefined);
                  error(undefined);
                  go('camera');
                }}
              >
                <fieldset className="camera-facing">
                  <legend>Camera</legend>
                  <div>
                    {(['user', 'environment'] as const).map((side) => (
                      <label className="check" key={side}>
                        <input
                          type="radio"
                          name="facing"
                          data-testid={'facing-' + side}
                          value={side}
                          checked={facing === side}
                          onChange={() => {
                            keepSession(false);
                            setFacing(side);
                          }}
                        />
                        {side === 'user'
                          ? tx('Front or webcam', 'Trước hoặc webcam')
                          : tx('Rear', 'Sau')}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <p className="session-info">
                  {sessionActive
                    ? tx(
                        'Stay in position. A three-dot check will run before the next test.',
                        'Giữ nguyên tư thế. Ứng dụng sẽ kiểm tra nhanh 3 chấm trước bài tiếp theo.',
                      )
                    : tx(
                        'After full calibration the camera stays on for retakes and other tests until you close it, save or end the session.',
                        'Sau khi hiệu chỉnh đầy đủ, camera vẫn mở để đo lại hoặc chuyển bài cho đến khi bạn đóng, lưu hoặc kết thúc phiên.',
                      )}
                </p>
                <small id="camera-consent">
                  {tx(
                    'Use fictional records only. Confirm the tester agrees. Video stays on this device without sound. Stop if uncomfortable. Stopping discards the unfinished take.',
                    'Chỉ dùng hồ sơ giả. Cần người thử đồng ý. Hình ảnh ở trên máy, không thu âm. Dừng nếu khó chịu. Lượt ghi dở sẽ bị xóa.',
                  )}
                </small>
              </Details>
              <div className="action-line">
                {battery && !current && !skipped.includes(selected) && (
                  <button className="plain" data-testid="skip-test" onClick={skipTest}>
                    {tx('Skip this test', 'Bỏ qua bài này')}
                  </button>
                )}
                {(entries.length > 0 || skipped.length > 0) && (
                  <button
                    className="plain"
                    {...(entries.length > 0 && dialogTrigger)}
                    onClick={leave}
                  >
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
                opensDialog={!battery}
                onClick={battery ? summary : leave}
                label={
                  battery ? tx('Review set', 'Xem bộ bài') : tx('End session', 'Kết thúc lượt')
                }
              />
              {kept[selected] && (
                <p role="alert" className="notice" data-testid="kept-previous">
                  {kept[selected] === 'stopped'
                    ? tx('The retake stopped early.', 'Lượt đo lại đã dừng giữa chừng.')
                    : tx('The retake lacked usable data.', 'Lượt đo lại không đủ dữ liệu.')}{' '}
                  {tx(
                    'Your earlier result and note are shown below.',
                    'Bên dưới là kết quả và ghi chú trước đó.',
                  )}
                </p>
              )}
              <section className="sheet stack result-card">
                <TechnicalResult
                  entry={current}
                  editingRuler={!!missing && current.npcCm !== null}
                />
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
                        readOnly={finishing}
                        onChange={(e) => setRuler(e.currentTarget.value)}
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="apply-ruler"
                      disabled={finishing || parseNpcCm(ruler) === null || !missing}
                      onClick={() => update(noteRuler(current, ruler))}
                    >
                      <Check />
                      {tx('Apply', 'Áp dụng')}
                    </button>
                  </div>
                )}
                <div className="result-actions">
                  {retryFirst && retake}
                  {battery ? (
                    <button
                      data-testid="next-live"
                      disabled={busy}
                      onClick={() => (remaining ? intro(remaining) : summary())}
                    >
                      {remaining
                        ? tx('Next test', 'Bài tiếp theo')
                        : tx('Review set', 'Xem bộ bài')}
                      <ArrowRight aria-hidden="true" />
                    </button>
                  ) : (
                    !missing && saveActions
                  )}
                  {!retryFirst && retake}
                </div>
                <label className="result-note">
                  {tx('Notes for this test', 'Ghi chú cho bài này')}
                  <textarea
                    maxLength={2000}
                    rows={2}
                    data-testid="trial-note"
                    readOnly={finishing}
                    value={current.clinicianNote}
                    onChange={(e) => update({ ...current, clinicianNote: e.currentTarget.value })}
                  />
                </label>
                {video && (
                  <button
                    className="plain replay-link"
                    data-testid="open-replay"
                    {...dialogTrigger}
                    onClick={() => setShowReplay(true)}
                  >
                    <Play aria-hidden="true" />
                    {tx('Watch temporary video', 'Xem lại video tạm')}
                  </button>
                )}
                {unavailable && (
                  <p role="alert">
                    {tx('No video was available for replay.', 'Không có video để xem lại.')}
                  </p>
                )}
                {video && showReplay && (
                  <Modal
                    title={tx('Temporary replay', 'Xem chậm tạm thời')}
                    lang={lang}
                    close={() => setShowReplay(false)}
                  >
                    <Replay
                      data={video}
                      lang={lang}
                      remove={() => {
                        setShowReplay(false);
                        setVideo(null);
                      }}
                    />
                  </Modal>
                )}
              </section>
            </section>
          )}
          {step === 'summary' && (
            <section className="narrow stack">
              <GoBack
                lang={lang}
                label={tx('End session', 'Kết thúc lượt')}
                opensDialog={entries.length > 0}
                onClick={leave}
              />
              <h1>{tx('Session review', 'Xem lại phiên')}</h1>
              <p>
                {tx(
                  'Only completed trials are included in the report. Retaking replaces the selected trial.',
                  'Báo cáo chỉ gồm các bài đã thực hiện. Lượt làm lại thay thế bài đã chọn.',
                )}
              </p>
              {remaining ? (
                <button data-testid="resume-live" onClick={() => intro(remaining)}>
                  {tx('Continue set', 'Tiếp tục bộ bài')}
                  <ArrowRight />
                </button>
              ) : (
                entries.length > 0 &&
                !missing && <div className="result-actions">{saveActions}</div>
              )}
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
                        {item && kept[id] && tx('Earlier result | ', 'Kết quả trước | ')}
                        {item
                          ? needsRetake(item)
                            ? tx('Not enough data', 'Thiếu dữ liệu')
                            : qualityName(lang, item)
                          : skipped.includes(id)
                            ? tx('Skipped', 'Bỏ qua')
                            : tx('Not started', 'Chưa thực hiện')}
                      </small>
                      <ArrowRight />
                    </button>
                  );
                })}
              </div>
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
      )}
    </>
  );
}
