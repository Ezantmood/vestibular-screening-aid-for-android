import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextInput,
} from 'react-native';
import { ChevronDown, ChevronUp, Save, UserRound, ClipboardPenLine } from 'lucide-react-native';
import { t } from '../../clinic/copy';
import {
  birthInput,
  normaliseDraft,
  possibleDuplicate,
  recordDraft,
  sameFields,
  RecordChanged,
  type PatientDraft,
} from '../../clinic/androidRecords';
import { patientFieldError } from '../../clinic/rules';
import type { Lang, Patient } from '../../clinic/types';
import { Field } from './bits';
import { Action, Choice, Note, s } from './SettingControls';
import { useBackGuard, type BackGuard } from './settingsTask';
import { PageScroll } from './navigation';
import { Reveal } from './motion';
import { clinicColors as c } from './clinicTheme';

type Prompt = 'discard' | 'identity' | 'code';

function birthError(draft: PatientDraft, lang: Lang) {
  const vi = lang === 'vi';
  if (!draft.birthDate) return vi ? 'Nhập ngày sinh.' : 'Enter a birth date.';
  if (draft.birthDate.replace(/\D/g, '').length !== 8)
    return vi ? 'Nhập đủ 8 chữ số.' : 'Enter 8 digits.';
  if (!patientFieldError(normaliseDraft(draft, lang), Infinity))
    return vi ? 'Ngày sinh ở tương lai.' : 'No future dates.';
  return vi ? 'Ngày không hợp lệ.' : 'Enter a valid date.';
}

type Props = {
  lang: Lang;
  patient: Patient | null;
  records: readonly Patient[];
  guard: BackGuard;
  navigation: ComponentProps<typeof PageScroll>['navigation'];
  discard: () => void;
  busy: boolean;
  save: (initial: Patient | null, data: PatientDraft) => Promise<void>;
};

export function RecordEditor({
  lang,
  patient,
  records,
  guard,
  navigation,
  discard,
  busy,
  save,
}: Props) {
  const vi = lang === 'vi';
  const { width, height, fontScale } = useWindowDimensions();
  const wideChoice = fontScale > 1.3 || width / fontScale < 320;
  const [initial] = useState(patient);
  const [original] = useState(() => recordDraft(initial, lang));
  const [draft, setDraft] = useState(original);
  const [more, setMore] = useState(!!patient);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [error, setError] = useState<'name' | 'birthDate' | 'write' | 'changed' | null>(null);
  const basics = useRef<View>(null);
  const nameGroup = useRef<View>(null);
  const birthGroup = useRef<View>(null);
  const name = useRef<TextInput>(null);
  const birth = useRef<TextInput>(null);
  const code = useRef<TextInput>(null);
  const notes = useRef<TextInput>(null);
  const dateHint = vi ? 'Ngày sinh' : 'Date of birth';
  const { scroll } = navigation;

  // Focusing an input scrolls it independently of its error. Centre both using the
  // first card's coordinates, even while the keyboard changes the scroll offset.
  const revealError = useCallback(() => {
    if (error !== 'name' && error !== 'birthDate') return;
    const group = error === 'name' ? nameGroup : birthGroup;
    const card = basics.current;
    const page = scroll.current;
    if (!card || !page) return;
    page.getNativeScrollRef()?.measureInWindow((_x, _y, _w, available) => {
      if (page !== scroll.current || card !== basics.current || !available) return;
      group.current?.measureLayout(card, (_, y, _width, h) => {
        if (page !== scroll.current || card !== basics.current || !h) return;
        const space = Math.max(0, (available - h) / 2);
        page.scrollTo({ y: Math.max(0, styles.page.padding + y - space), animated: false });
      });
    });
  }, [error, scroll]);
  useEffect(() => {
    if (error !== 'name' && error !== 'birthDate') return;
    const frame = requestAnimationFrame(revealError);
    const keyboard = Keyboard.addListener('keyboardDidShow', revealError);
    return () => {
      cancelAnimationFrame(frame);
      keyboard.remove();
    };
  }, [error, width, height, fontScale, revealError]);

  function edit(patch: Partial<PatientDraft>) {
    if (busy) return;
    setPrompt(null);
    setDraft((prev) => ({ ...prev, ...patch }));
    if (error === 'write' || (error && error in patch)) setError(null);
  }

  function ask(next: Prompt) {
    Keyboard.dismiss();
    setPrompt(next);
    navigation.scroll.current?.scrollTo({ y: 0, animated: false });
  }
  useBackGuard(guard, () => {
    if (busy) return true;
    if (prompt) {
      setPrompt(null);
      return true;
    }
    if (sameFields(original, draft)) return false;
    ask('discard');
    return true;
  });

  async function submit(confirmed = false) {
    if (busy) return;
    const data = normaliseDraft(draft, lang);
    const problem = patientFieldError(data, Date.now());
    setError(problem);
    setPrompt(null);
    if (problem) {
      (problem === 'name' ? name : birth).current?.focus();
      if (problem === error) revealError();
      return;
    }
    const duplicate = possibleDuplicate(records, initial, data);
    if (duplicate && (!confirmed || duplicate !== prompt)) {
      ask(duplicate);
      return;
    }
    Keyboard.dismiss();
    try {
      await save(initial, data);
    } catch (cause) {
      setError(cause instanceof RecordChanged ? 'changed' : 'write');
      navigation.scroll.current?.scrollTo({ y: 0, animated: false });
    }
  }
  const detail = more
    ? null
    : [
        draft.externalId.trim(),
        draft.sex !== 'unspecified' && t(lang, draft.sex),
        draft.notes.trim() && (vi ? 'Có ghi chú' : 'With notes'),
      ]
        .filter(Boolean)
        .join('  |  ');
  return (
    <>
      <PageScroll navigation={navigation} contentStyle={styles.page}>
        {prompt && (
          <Reveal>
            <View style={s.sheet} testID="record-confirmation">
              <Text accessibilityRole="header" style={s.heading}>
                {prompt === 'discard'
                  ? vi
                    ? 'Bỏ thay đổi chưa lưu?'
                    : 'Discard unsaved changes?'
                  : prompt === 'code'
                    ? vi
                      ? 'Mã này đã được dùng'
                      : 'Record ID in use'
                    : vi
                      ? 'Đã có hồ sơ cùng tên và ngày sinh'
                      : 'Same name and date of birth'}
              </Text>
              {prompt !== 'discard' && (
                <Note kind="warning" testID="duplicate-warning">
                  {vi
                    ? 'Kiểm tra lại trước khi lưu. Hai hồ sơ sẽ được giữ riêng.'
                    : 'Check the details before saving. The records will stay separate.'}
                </Note>
              )}
              <Text style={s.detail}>
                {[draft.name.trim(), draft.externalId.trim(), draft.birthDate]
                  .filter(Boolean)
                  .join('  |  ')}
              </Text>
              <Action
                testID="record-continue"
                label={
                  prompt === 'discard'
                    ? vi
                      ? 'Tiếp tục sửa'
                      : 'Keep editing'
                    : vi
                      ? 'Kiểm tra lại'
                      : 'Review details'
                }
                onPress={() => {
                  setPrompt(null);
                  if (prompt === 'code') {
                    setMore(true);
                    requestAnimationFrame(() => code.current?.focus());
                  }
                }}
              />
              {prompt === 'discard' ? (
                <Action
                  testID="record-discard"
                  label={vi ? 'Bỏ thay đổi' : 'Discard changes'}
                  tone="remove"
                  onPress={discard}
                />
              ) : (
                <Action
                  testID="record-separate"
                  label={vi ? 'Vẫn lưu riêng' : 'Save separately'}
                  tone="plain"
                  onPress={() => void submit(true)}
                />
              )}
            </View>
          </Reveal>
        )}
        {error === 'write' && (
          <Note kind="error" testID="record-failed">
            {t(lang, 'failed') + ' ' + (vi ? 'Bản nháp vẫn còn.' : 'Your draft is still here.')}
          </Note>
        )}
        {error === 'changed' && (
          <Note kind="warning" testID="record-changed">
            {vi
              ? 'Hồ sơ đã thay đổi trên máy. Bản nháp vẫn còn. Quay lại danh sách và mở lại trước khi sửa.'
              : 'The saved record changed. Your draft is still here. Reopen the record from the list before editing.'}
          </Note>
        )}
        <View ref={basics} collapsable={false} style={s.sheet}>
          <View style={s.inline}>
            <UserRound color={c.primary} size={21} />
            <Text style={[s.heading, s.flex]} accessibilityRole="header">
              {initial
                ? vi
                  ? 'Sửa hồ sơ'
                  : 'Edit record'
                : vi
                  ? 'Thông tin cơ bản'
                  : 'Basic details'}
            </Text>
          </View>
          <Field
            label={t(lang, 'patientName')}
            testID="patient-name"
            value={draft.name}
            fieldRef={nameGroup}
            inputRef={name}
            next={birth}
            editable={!busy}
            onChangeText={(name) => edit({ name })}
            error={error === 'name' ? (vi ? 'Nhập họ tên.' : 'Enter a name.') : undefined}
          />
          <Field
            label={dateHint}
            testID="patient-birth"
            value={draft.birthDate}
            fieldRef={birthGroup}
            inputRef={birth}
            next={more ? code : undefined}
            editable={!busy}
            placeholder={vi ? 'DD/MM/YYYY' : 'YYYY-MM-DD'}
            keyboardType="number-pad"
            onChangeText={(text) => edit({ birthDate: birthInput(text, lang) })}
            error={error === 'birthDate' ? birthError(draft, lang) : undefined}
          />
        </View>
        <View style={styles.group}>
          <Pressable
            android_disableSound
            testID="patient-options"
            accessibilityRole="button"
            accessibilityState={{ expanded: more, disabled: busy }}
            aria-expanded={more}
            disabled={busy}
            style={({ pressed }) => [styles.head, pressed && s.pressed]}
            onPress={() => {
              Keyboard.dismiss();
              setMore(!more);
            }}
          >
            <ClipboardPenLine size={20} color={c.primary} />
            <View style={s.flex}>
              <Text style={s.label}>
                {vi ? 'Mã, giới tính và ghi chú' : 'Record ID, sex and notes'}
              </Text>
              {!more && (
                <Text numberOfLines={2} style={s.detail}>
                  {detail || (vi ? 'Không bắt buộc' : 'Optional')}
                </Text>
              )}
            </View>
            {more ? (
              <ChevronUp size={20} color={c.primary} />
            ) : (
              <ChevronDown size={20} color={c.primary} />
            )}
          </Pressable>
          {more && (
            <Reveal>
              <View style={styles.body}>
                <Field
                  label={vi ? 'Mã hồ sơ' : 'Record ID'}
                  testID="patient-id"
                  value={draft.externalId}
                  inputRef={code}
                  next={notes}
                  editable={!busy}
                  onChangeText={(externalId) => edit({ externalId })}
                />
                <View style={s.section}>
                  <Text style={s.label}>{t(lang, 'sex')}</Text>
                  <View style={s.choices}>
                    {(['female', 'male', 'other', 'unspecified'] as const).map((sex) => (
                      <View key={sex} style={wideChoice ? styles.fullOption : styles.option}>
                        <Choice
                          testID={'sex-' + sex}
                          label={t(lang, sex)}
                          selected={draft.sex === sex}
                          disabled={busy}
                          onPress={() => edit({ sex })}
                        />
                      </View>
                    ))}
                  </View>
                </View>
                <Field
                  label={vi ? 'Ghi chú hồ sơ' : 'Record notes'}
                  testID="patient-notes"
                  inputRef={notes}
                  multiline
                  value={draft.notes}
                  editable={!busy}
                  onChangeText={(notes) => edit({ notes })}
                />
              </View>
            </Reveal>
          )}
        </View>
      </PageScroll>
      {!prompt && (
        <View style={styles.dock}>
          <Action
            icon={Save}
            label={
              busy
                ? vi
                  ? 'Đang lưu…'
                  : 'Saving…'
                : error === 'write'
                  ? vi
                    ? 'Thử lưu lại'
                    : 'Retry save'
                  : initial
                    ? vi
                      ? 'Lưu thay đổi'
                      : 'Save changes'
                    : vi
                      ? 'Lưu hồ sơ'
                      : 'Save record'
            }
            testID="patient-save"
            onPress={() => void submit()}
            busy={busy}
            disabled={error === 'changed'}
          />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fullOption: { width: '100%' },
  page: {
    padding: 16,
    paddingBottom: 28,
    gap: 14,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 620,
  },
  group: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: 'white',
  },
  head: { minHeight: 56, padding: 15, gap: 10, alignItems: 'center', flexDirection: 'row' },
  body: { borderTopWidth: 1, borderColor: c.border, padding: 15, gap: 14 },
  option: { flexBasis: '47%', flexGrow: 1, flexShrink: 1, minWidth: 106 },
  dock: {
    borderTopWidth: 1,
    borderColor: c.border,
    backgroundColor: 'white',
    paddingHorizontal: 16,
    paddingVertical: 7,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 620,
  },
});
