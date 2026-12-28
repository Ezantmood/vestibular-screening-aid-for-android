import { useRef, useState } from 'react';
import { Keyboard, Text, View, type TextInput } from 'react-native';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { t } from '../../clinic/copy';
import { feedbackContent, FEEDBACK_LIMITS, type FeedbackDraft } from '../../clinic/feedback';
import { sendFeedback } from '../../clinic/feedbackInbox';
import type { Lang } from '../../clinic/types';
import { Field } from './bits';
import { Action, Choice, Note, s } from './SettingControls';
import { CircleCheck, Send, ShieldCheck } from 'lucide-react-native';
import { Reveal } from './motion';
import { useBackGuard, useSettingsTask, type BackGuard } from './settingsTask';

export default function FeedbackPage({
  uid,
  lang,
  onClose,
  guard,
  scrollTop,
}: {
  uid: string;
  lang: Lang;
  onClose: () => void;
  guard: BackGuard;
  scrollTop: () => void;
}) {
  const vi = lang === 'vi';
  const [draft, setDraft] = useState<FeedbackDraft>({
    kind: 'feedback',
    message: '',
    screen: '',
    steps: '',
  });
  const [invalid, setInvalid] = useState(false);
  const [sent, setSent] = useState(false);
  const [discard, setDiscard] = useState(false);
  const task = useSettingsTask(lang);
  const input = useRef<TextInput>(null);
  const ticket = useRef<{ id: string; createdAtMs: number } | null>(null);
  useBackGuard(guard, () => {
    if (task.pending.current) return true;
    if (sent || !(draft.message || draft.screen || draft.steps)) return false;
    setDiscard(!discard);
    Keyboard.dismiss();
    scrollTop();
    return true;
  });
  function edit(patch: Partial<FeedbackDraft>) {
    if (task.pending.current) return;
    ticket.current = null;
    task.clear();
    setDiscard(false);
    setInvalid(false);
    setDraft((previous) => ({ ...previous, ...patch }));
  }

  async function submit() {
    if (task.pending.current) return;
    setDiscard(false);
    const content = feedbackContent(draft);
    if (!content) {
      setInvalid(true);
      scrollTop();
      input.current?.focus();
      return;
    }
    Keyboard.dismiss();
    const ok = await task.run(
      'send',
      async () => {
        ticket.current ??= { id: randomUUID(), createdAtMs: Date.now() };
        await sendFeedback(
          uid,
          { ...ticket.current, content },
          Constants.expoConfig?.version ?? 'unknown',
        );
      },
      t(lang, 'feedbackFailed'),
    );
    if (ok) {
      setSent(true);
      scrollTop();
    }
  }
  if (sent)
    return (
      <Reveal>
        <View style={s.sheet} testID="feedback-sent">
          <CircleCheck color="#076960" size={36} />
          <Text accessibilityLiveRegion="polite" style={s.title}>
            {t(lang, 'feedbackSent')}
          </Text>
          <Text style={s.label}>{t(lang, 'feedbackSentDetail')}</Text>
          <Action label={t(lang, 'done')} testID="feedback-done" onPress={onClose} />
        </View>
      </Reveal>
    );
  return (
    <View style={s.stack}>
      {discard && (
        <Reveal>
          <View style={s.sheet}>
            <Text style={s.heading}>
              {vi ? 'Bỏ nội dung chưa gửi?' : 'Discard this unsent message?'}
            </Text>
            <Action
              testID="feedback-continue"
              label={vi ? 'Viết tiếp' : 'Keep writing'}
              onPress={() => setDiscard(false)}
            />
            <Action
              testID="feedback-discard"
              label={vi ? 'Bỏ nội dung' : 'Discard message'}
              tone="remove"
              onPress={onClose}
            />
          </View>
        </Reveal>
      )}
      <View style={s.choices}>
        {(['feedback', 'bug'] as const).map((kind) => (
          <Choice
            key={kind}
            testID={'feedback-' + kind}
            label={t(lang, kind === 'bug' ? 'feedbackBug' : 'feedbackIdea')}
            selected={draft.kind === kind}
            disabled={task.blocked}
            onPress={() => {
              if (kind !== draft.kind) edit({ kind });
            }}
          />
        ))}
      </View>
      <Note icon={ShieldCheck} kind="warning">
        {t(lang, 'feedbackHint')}
      </Note>
      <View style={s.sheet}>
        <View>
          <Field
            label={t(lang, 'feedbackMessage')}
            value={draft.message}
            inputRef={input}
            error={invalid ? t(lang, 'feedbackRequired') : undefined}
            onChangeText={(message) => edit({ message })}
            multiline
            editable={!task.blocked}
            maxLength={FEEDBACK_LIMITS.message}
            testID="feedback-message"
          />
          <Text style={[s.detail, { textAlign: 'right' }]}>
            {draft.message.length} / {FEEDBACK_LIMITS.message}
          </Text>
        </View>
        {draft.kind === 'bug' && (
          <Reveal>
            <View style={s.stack}>
              <Field
                label={t(lang, 'feedbackScreen')}
                testID="feedback-screen"
                value={draft.screen}
                onChangeText={(screen) => edit({ screen })}
                editable={!task.blocked}
                maxLength={FEEDBACK_LIMITS.screen}
              />
              <Field
                label={t(lang, 'feedbackSteps')}
                testID="feedback-steps"
                value={draft.steps}
                onChangeText={(steps) => edit({ steps })}
                multiline
                editable={!task.blocked}
                maxLength={FEEDBACK_LIMITS.steps}
              />
            </View>
          </Reveal>
        )}
        {task.error && (
          <Note testID="feedback-failed" kind="error">
            {task.error.message}
          </Note>
        )}
        <Action
          testID="feedback-send"
          busy={task.blocked}
          icon={Send}
          label={
            task.error
              ? vi
                ? 'Gửi lại'
                : 'Retry'
              : t(lang, task.blocked ? 'feedbackSending' : 'feedbackSend')
          }
          onPress={() => void submit()}
        />
      </View>
    </View>
  );
}
