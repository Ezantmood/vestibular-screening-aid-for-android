export const FEEDBACK_LIMITS = { message: 2000, screen: 100, steps: 1200 } as const;

export type FeedbackDraft = {
  kind: 'feedback' | 'bug';
  message: string;
  screen: string;
  steps: string;
};

export function feedbackContent(draft: FeedbackDraft) {
  const message = draft.message.trim();
  const screen = draft.kind === 'bug' ? draft.screen.trim() : '';
  const steps = draft.kind === 'bug' ? draft.steps.trim() : '';
  if (
    !message ||
    message.length > FEEDBACK_LIMITS.message ||
    screen.length > FEEDBACK_LIMITS.screen ||
    steps.length > FEEDBACK_LIMITS.steps
  )
    return null;
  return { kind: draft.kind, message, screen, steps };
}
