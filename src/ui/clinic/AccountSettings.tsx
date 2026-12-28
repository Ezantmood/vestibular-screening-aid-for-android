import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, StyleSheet, Text, View, type TextInput } from 'react-native';
import { ImagePlus, Save, Trash2 } from 'lucide-react-native';
import { clinicLogoDataUri, pickAndSaveClinicLogo, removeClinicLogo } from '../../clinic/logoFile';
import { t } from '../../clinic/copy';
import type { ClinicProfile, Lang } from '../../clinic/types';
import { Field } from './bits';
import { BrandIcon } from './Visual';
import { Action, Avatar, Note, Section, s } from './SettingControls';
import { useBackGuard, useSettingsTask, type BackGuard, type Commit } from './settingsTask';
import { Reveal } from './motion';
import { clinicColors as c } from './clinicTheme';

export function AccountSettings({
  profile,
  lang,
  guard,
  commit,
  saved,
  discard,
  scrollTop,
}: {
  profile: ClinicProfile;
  lang: Lang;
  guard: BackGuard;
  commit: Commit;
  saved: () => void;
  discard: () => void;
  scrollTop: () => void;
}) {
  const vi = lang === 'vi';
  const { uid } = profile;
  const [draft, setDraft] = useState({
    name: profile.name,
    specialty: profile.specialty,
    workplace: profile.workplace,
  });
  const [savedDraft, setSavedDraft] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoNotice, setLogoNotice] = useState('');
  const [confirmLogo, setConfirmLogo] = useState(false);
  const specialty = useRef<TextInput>(null);
  const workplace = useRef<TextInput>(null);
  const task = useSettingsTask(lang);
  const dirty =
    draft.name !== profile.name ||
    draft.workplace !== profile.workplace ||
    draft.specialty !== profile.specialty;

  useEffect(() => {
    let live = true;
    void clinicLogoDataUri(uid)
      .then((value) => {
        if (live) setLogo(value);
      })
      .catch(() => {
        if (live) setLogoNotice(t(lang, 'logoFailed'));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [uid, lang]);

  useBackGuard(guard, () => {
    if (task.pending.current) return true;
    if (confirmLogo) {
      setConfirmLogo(false);
      return true;
    }
    if (confirmDiscard) {
      setConfirmDiscard(false);
      return true;
    }
    if (!dirty) return false;
    Keyboard.dismiss();
    setConfirmDiscard(true);
    scrollTop();
    return true;
  });
  function edit(key: keyof typeof draft, value: string) {
    setDraft({ ...draft, [key]: value });
    setConfirmDiscard(false);
    setSavedDraft(false);
    if (task.error?.key === 'profile') task.clear();
  }
  async function save() {
    Keyboard.dismiss();
    setConfirmDiscard(false);
    const next = {
      name: draft.name.trim(),
      specialty: draft.specialty.trim(),
      workplace: draft.workplace.trim(),
    };
    if (
      await task.run('profile', async () => {
        await commit((data) => {
          const current = data.profiles.find((p) => p.uid === uid);
          if (!current) throw Error('Account unavailable');
          Object.assign(current, next);
        });
      })
    ) {
      setDraft(next);
      setConfirmDiscard(false);
      setSavedDraft(true);
      saved();
    }
  }
  function changeLogo(remove: boolean) {
    setLogoNotice('');
    setConfirmLogo(false);
    void task.run(
      'logo',
      async () => {
        if (remove) {
          await removeClinicLogo(uid);
          setLogo(null);
          setLogoNotice(t(lang, 'logoRemoved'));
          return;
        }
        const result = await pickAndSaveClinicLogo(uid);
        if (result === 'canceled') return;
        if (result !== 'saved') {
          setLogoNotice(
            t(
              lang,
              result === 'size' ? 'logoTooBig' : result === 'type' ? 'logoType' : 'logoFailed',
            ),
          );
          return;
        }
        const uri = await clinicLogoDataUri(uid);
        if (!uri) throw Error('Missing logo');
        setLogo(uri);
        setLogoNotice(t(lang, 'logoSaved'));
        saved();
      },
      t(lang, 'logoFailed'),
    );
  }
  const logoSuccess = logoNotice === t(lang, 'logoSaved') || logoNotice === t(lang, 'logoRemoved');
  return (
    <View style={s.stack}>
      {confirmDiscard && (
        <Reveal>
          <View style={s.sheet}>
            <Text style={s.heading}>
              {vi ? 'Bỏ thay đổi chưa lưu?' : 'Discard unsaved changes?'}
            </Text>
            <Action
              label={vi ? 'Tiếp tục sửa' : 'Keep editing'}
              testID="profile-continue"
              onPress={() => setConfirmDiscard(false)}
            />
            <Action
              label={vi ? 'Bỏ thay đổi' : 'Discard changes'}
              testID="profile-discard"
              tone="remove"
              onPress={discard}
            />
          </View>
        </Reveal>
      )}
      <View style={s.sheet}>
        <View style={s.inline}>
          <Avatar name={profile.name || profile.email} />
          <View style={s.flex}>
            <Text style={s.label}>{t(lang, profile.role === 'admin' ? 'admin' : 'clinician')}</Text>
            <Text style={s.detail}>{profile.email}</Text>
          </View>
        </View>
        <Field
          testID="profile-name"
          label={t(lang, 'yourName')}
          value={draft.name}
          onChangeText={(v) => edit('name', v)}
          next={specialty}
          editable={!task.blocked}
        />
        <Field
          testID="profile-specialty"
          label={t(lang, 'specialty')}
          value={draft.specialty}
          onChangeText={(v) => edit('specialty', v)}
          inputRef={specialty}
          next={workplace}
          editable={!task.blocked}
        />
        <Field
          testID="profile-workplace"
          label={t(lang, 'workplace')}
          value={draft.workplace}
          onChangeText={(v) => edit('workplace', v)}
          inputRef={workplace}
          editable={!task.blocked}
        />
        {task.error?.key === 'profile' && (
          <Note testID="profile-error" kind="error">
            {task.error.message}
          </Note>
        )}
        {savedDraft && (
          <Note testID="profile-saved" kind="success">
            {t(lang, 'saved')}
          </Note>
        )}
        <Action
          icon={Save}
          testID="save-profile"
          label={t(lang, 'saveProfile')}
          disabled={!dirty || task.blocked}
          busy={task.busy === 'profile'}
          onPress={() => void save()}
        />
      </View>
      <Section label={vi ? 'Logo trên báo cáo PDF' : 'PDF report logo'}>
        <View style={s.sheet}>
          <View style={style.letterhead} testID="logo-preview">
            {loading ? (
              <Text style={s.detail}>{vi ? 'Đang tải…' : 'Loading…'}</Text>
            ) : logo ? (
              <Image
                testID="profile-logo"
                source={{ uri: logo }}
                accessibilityLabel={vi ? 'Logo tùy chỉnh' : 'Custom logo'}
                resizeMode="contain"
                style={style.logo}
              />
            ) : (
              <BrandIcon size={46} />
            )}
            <Text style={[s.label, style.center]}>
              {profile.workplace || 'Vestibular Screening Aid'}
            </Text>
          </View>
          <Text style={s.detail}>
            {vi
              ? 'JPG hoặc PNG, tối đa 1,5 MB. Logo được lưu ngay trên máy.'
              : 'JPG or PNG up to 1.5 MB. Logo changes are saved on this device immediately.'}
          </Text>
          {logoNotice !== '' && (
            <Note kind={logoSuccess ? 'success' : 'error'} testID="logo-notice">
              {logoNotice}
            </Note>
          )}
          {task.error?.key === 'logo' && <Note kind="error">{task.error.message}</Note>}
          {confirmLogo ? (
            <Reveal scrollIntoView>
              <View style={s.section}>
                <Text style={s.label}>
                  {vi
                    ? 'Bỏ logo này và dùng lại logo mặc định?'
                    : 'Remove this logo and restore the default?'}
                </Text>
                <Action
                  testID="logo-cancel"
                  label={vi ? 'Giữ logo' : 'Keep logo'}
                  onPress={() => setConfirmLogo(false)}
                />
                <Action
                  testID="logo-confirm"
                  label={t(lang, 'logoRemove')}
                  tone="remove"
                  onPress={() => changeLogo(true)}
                />
              </View>
            </Reveal>
          ) : (
            <>
              <Action
                testID="logo-pick"
                label={logo ? (vi ? 'Đổi logo' : 'Replace logo') : t(lang, 'logoPick')}
                tone="plain"
                icon={ImagePlus}
                onPress={() => changeLogo(false)}
                busy={task.busy === 'logo'}
                disabled={loading || task.blocked}
              />
              {logo && (
                <Action
                  testID="logo-remove"
                  icon={Trash2}
                  tone="remove"
                  disabled={task.blocked}
                  label={t(lang, 'logoRemove')}
                  onPress={() => setConfirmLogo(true)}
                />
              )}
            </>
          )}
        </View>
      </Section>
    </View>
  );
}
const style = StyleSheet.create({
  letterhead: {
    backgroundColor: '#F6F9FF',
    borderRadius: 12,
    padding: 14,
    borderColor: c.border,
    borderWidth: 1,
    alignItems: 'center',
    gap: 6,
  },
  center: { textAlign: 'center' },
  logo: { width: '100%', height: 60 },
});
