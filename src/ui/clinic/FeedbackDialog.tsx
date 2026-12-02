import { useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { t } from '../../clinic/copy';
import { feedbackContent, FEEDBACK_LIMITS, type FeedbackDraft } from '../../clinic/feedback';
import { sendFeedback } from '../../clinic/feedbackInbox';
import type { Lang } from '../../clinic/types';
import { CameraButton, cameraColors } from '../components/CameraUI';
import { Chip, Field } from './bits';

export default function FeedbackDialog({
  uid,
  lang,
  onClose,
}: {
  uid: string;
  lang: Lang;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<FeedbackDraft>({
    kind: 'feedback',
    message: '',
    screen: '',
    steps: '',
  });
  const [status, setStatus] = useState<'idle' | 'invalid' | 'failed' | 'sent'>('idle');
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const ticket = useRef<{ id: string; createdAtMs: number } | null>(null);

  function edit(patch: Partial<FeedbackDraft>) {
    if (busy.current) return;
    ticket.current = null;
    setStatus('idle');
    setDraft((previous) => ({ ...previous, ...patch }));
  }

  function close() {
    if (!busy.current) onClose();
  }

  async function submit() {
    if (busy.current) return;
    const content = feedbackContent(draft);
    if (!content) {
      setStatus('invalid');
      return;
    }
    busy.current = true;
    setSending(true);
    setStatus('idle');
    try {
      ticket.current ??= { id: randomUUID(), createdAtMs: Date.now() };
      await sendFeedback(
        uid,
        { ...ticket.current, content },
        Constants.expoConfig?.version ?? 'unknown',
      );
      setStatus('sent');
    } catch {
      setStatus('failed');
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <Modal transparent onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.shade}>
          <View style={styles.panel}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
              <Text accessibilityRole="header" style={styles.title}>
                {t(lang, status === 'sent' ? 'feedbackSent' : 'feedback')}
              </Text>
              {status === 'sent' ? (
                <>
                  <Text accessibilityLiveRegion="polite" style={styles.body}>
                    {t(lang, 'feedbackSentDetail')}
                  </Text>
                  <CameraButton title={t(lang, 'done')} onPress={close} />
                </>
              ) : (
                <>
                  <View style={styles.row}>
                    <Chip
                      label={t(lang, 'feedbackIdea')}
                      active={draft.kind === 'feedback'}
                      onPress={() => draft.kind !== 'feedback' && edit({ kind: 'feedback' })}
                    />
                    <Chip
                      label={t(lang, 'feedbackBug')}
                      active={draft.kind === 'bug'}
                      onPress={() => draft.kind !== 'bug' && edit({ kind: 'bug' })}
                    />
                  </View>
                  <Text style={styles.body}>{t(lang, 'feedbackHint')}</Text>
                  <Field
                    label={t(lang, 'feedbackMessage')}
                    value={draft.message}
                    onChangeText={(message) => edit({ message })}
                    multiline
                    editable={!sending}
                    maxLength={FEEDBACK_LIMITS.message}
                    testID="feedback-message"
                  />
                  {draft.kind === 'bug' && (
                    <>
                      <Field
                        label={t(lang, 'feedbackScreen')}
                        value={draft.screen}
                        onChangeText={(screen) => edit({ screen })}
                        editable={!sending}
                        maxLength={FEEDBACK_LIMITS.screen}
                      />
                      <Field
                        label={t(lang, 'feedbackSteps')}
                        value={draft.steps}
                        onChangeText={(steps) => edit({ steps })}
                        multiline
                        editable={!sending}
                        maxLength={FEEDBACK_LIMITS.steps}
                      />
                    </>
                  )}
                  {(status === 'failed' || status === 'invalid') && (
                    <Text accessibilityLiveRegion="polite" style={styles.error}>
                      {t(lang, status === 'failed' ? 'feedbackFailed' : 'feedbackRequired')}
                    </Text>
                  )}
                  <CameraButton
                    title={t(lang, sending ? 'feedbackSending' : 'feedbackSend')}
                    onPress={() => void submit()}
                    disabled={sending}
                    testID="feedback-send"
                  />
                  <CameraButton
                    title={t(lang, 'back')}
                    onPress={close}
                    disabled={sending}
                    tone="secondary"
                  />
                </>
              )}
            </ScrollView>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, backgroundColor: '#102836A8', justifyContent: 'center', paddingHorizontal: 16 },
  panel: {
    maxHeight: '92%',
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: '#FFF',
    borderRadius: 18,
  },
  content: { padding: 18, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  title: { color: cameraColors.ink, fontSize: 21, fontWeight: '700' },
  body: { color: cameraColors.ink, fontSize: 14, lineHeight: 20 },
  error: { color: cameraColors.danger, fontSize: 14, lineHeight: 20 },
});
