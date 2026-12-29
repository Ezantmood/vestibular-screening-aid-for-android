import { useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { feedbackContent, FEEDBACK_LIMITS, type FeedbackDraft } from '../src/clinic/feedback';
import { sendFeedback } from '../src/clinic/feedbackInbox';
import { Modal, tr } from '../web/ui';
import { newTicket } from './services';
import { useClinic } from './context';

const blank: FeedbackDraft = { kind: 'feedback', message: '', screen: '', steps: '' };
export function Feedback({ open, close }: { open: boolean; close: () => void }) {
  const { lang, who, notify } = useClinic(),
    tx = tr(lang);
  const [draft, setDraft] = useState<FeedbackDraft>(blank);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const ticket = useRef<{ fingerprint: string; id: string; createdAtMs: number } | undefined>(
    undefined,
  );
  if (!open) return null;
  const content = feedbackContent(draft);
  async function send() {
    if (!content || sending) return;
    setSending(true);
    setFailed(false);
    const fingerprint = JSON.stringify(content);
    if (!ticket.current || ticket.current.fingerprint !== fingerprint)
      ticket.current = newTicket(fingerprint);
    try {
      const { id, createdAtMs } = ticket.current;
      await sendFeedback(who.uid, { id, createdAtMs, content }, 'web-0.5.0');
      notify(tx('Feedback received.', 'Đã nhận phản hồi.'));
      setDraft(blank);
      ticket.current = undefined;
      close();
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }
  return (
    <Modal
      lang={lang}
      title={tx('Feedback', 'Phản hồi')}
      close={() => {
        if (sending) return;
        if (!failed) setDraft(blank);
        close();
      }}
    >
      <p className="notice">
        {tx(
          'Only the text below and your account ID go to the project team. Leave out names, health details, passwords and verification codes.',
          'Nhóm dự án nhận nội dung bên dưới cùng mã tài khoản. Không ghi tên, thông tin sức khỏe, mật khẩu hoặc mã xác minh.',
        )}
      </p>
      <form
        className="stack"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label>
          {tx('Topic', 'Chủ đề')}
          <select
            value={draft.kind}
            data-testid="feedback-kind"
            disabled={sending}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as FeedbackDraft['kind'] })}
          >
            <option value="feedback">{tx('Suggestion', 'Góp ý')}</option>
            <option value="bug">{tx('Report a problem', 'Báo lỗi')}</option>
          </select>
        </label>
        {draft.kind === 'bug' && (
          <>
            <label>
              {tx('Screen', 'Màn hình')}
              <input
                value={draft.screen}
                maxLength={FEEDBACK_LIMITS.screen}
                disabled={sending}
                onChange={(e) => setDraft({ ...draft, screen: e.target.value })}
              />
            </label>
            <label>
              {tx('Steps to reproduce', 'Các bước tái hiện')}
              <textarea
                rows={2}
                value={draft.steps}
                maxLength={FEEDBACK_LIMITS.steps}
                disabled={sending}
                onChange={(e) => setDraft({ ...draft, steps: e.target.value })}
              />
            </label>
          </>
        )}
        <label>
          {tx('Message', 'Nội dung')}
          <textarea
            rows={4}
            data-testid="feedback-text"
            value={draft.message}
            maxLength={FEEDBACK_LIMITS.message}
            required
            disabled={sending}
            onChange={(e) => setDraft({ ...draft, message: e.target.value })}
          />
        </label>
        {failed && (
          <p className="problem" role="alert">
            {tx(
              'Could not send. Your text is still here. Check your connection and retry.',
              'Chưa gửi được. Nội dung vẫn còn ở đây. Kiểm tra kết nối và thử lại.',
            )}
          </p>
        )}
        <button type="submit" data-testid="send" disabled={!content || sending}>
          <Send />
          {sending
            ? tx('Sending…', 'Đang gửi…')
            : failed
              ? tx('Retry', 'Thử lại')
              : tx('Send feedback', 'Gửi phản hồi')}
        </button>
      </form>
    </Modal>
  );
}
