import { useEffect, useState } from 'react';
import { ChevronRight, Files } from 'lucide-react';
import { DAY_MS } from '../src/clinic/types';
import { testInfo } from '../src/clinic/copy';
import { resultDate } from '../src/clinic/reportValues';
import { dialogTrigger, Modal, tr } from '../web/ui';
import { useClinic } from './context';
import { PatientIdentifiers } from './Patients';
import type { TrialDraft } from './records';

export function Drafts({ resume }: { resume: (draft: TrialDraft) => void }) {
  const { view, lang, busy } = useClinic();
  const tx = tr(lang);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const drafts = view.drafts.filter(
    (d) =>
      d.updatedAt + DAY_MS > now &&
      (d.patientId === null || view.patients.some((p) => p.id === d.patientId && !p.deletedAt)),
  );
  const next = drafts.at(-1);
  useEffect(() => {
    if (!next) return;
    const refresh = () => setNow(Date.now());
    const expiry = setTimeout(refresh, Math.max(1, next.updatedAt + DAY_MS - Date.now() + 1));
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(expiry);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [next]);
  if (!drafts.length && !open) return null;
  const title = tx('Drafts', 'Bản nháp');
  return (
    <>
      {!!drafts.length && (
        <button
          className="plain draft-toggle"
          {...dialogTrigger}
          data-testid="drafts"
          onClick={() => {
            setNow(Date.now());
            setOpen(true);
          }}
        >
          <Files aria-hidden="true" />
          {title} <span>{drafts.length}</span>
        </button>
      )}
      {open && (
        <Modal lang={lang} title={title} close={() => setOpen(false)}>
          <p>
            {tx(
              'Drafts stay here for 24 hours after the last save. Video is never included.',
              'Nháp lưu tại đây 24 giờ từ lần lưu cuối. Không lưu video.',
            )}
          </p>
          {!drafts.length && (
            <p role="status">
              {tx('No drafts remain available.', 'Không còn bản nháp trong hạn lưu.')}
            </p>
          )}
          <div className="entry-list draft-list">
            {drafts.map((d) => {
              const patient = view.patients.find((p) => p.id === d.patientId && !p.deletedAt);
              const test =
                d.plan.length === 1 ? testInfo(lang, d.plan[0]).title : tx('Test set', 'Bộ bài');
              return (
                <button
                  className="entry"
                  key={d.id}
                  disabled={busy}
                  data-testid="resume-draft"
                  onClick={() => {
                    if (d.updatedAt + DAY_MS <= Date.now()) {
                      setNow(Date.now());
                      return;
                    }
                    setOpen(false);
                    resume(d);
                  }}
                >
                  <span>
                    <strong>{patient?.name ?? test}</strong>
                    {patient && <PatientIdentifiers patient={patient} compact />}
                    {(patient || d.plan.length > 1) && (
                      <span className="draft-progress">
                        {patient && test}
                        {d.plan.length > 1 && (
                          <>
                            {patient && ' | '}
                            {d.entries.length}/{d.plan.length}
                            {d.skipped.length > 0 &&
                              ' | ' + tx('Skipped ', 'Bỏ qua ') + d.skipped.length}
                          </>
                        )}
                      </span>
                    )}
                    <small>
                      {tx('Saved ', 'Đã lưu ')}
                      {resultDate(new Date(d.updatedAt).toISOString(), lang)}
                    </small>
                    <small>
                      {tx('Expires ', 'Hết hạn ')}
                      {resultDate(new Date(d.updatedAt + DAY_MS).toISOString(), lang)}
                    </small>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}
