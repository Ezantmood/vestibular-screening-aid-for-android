import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AudioLines,
  BadgeCheck,
  Camera,
  ClipboardList,
  Languages,
  LogOut,
  MessageSquareText,
  ShieldCheck,
  Settings2,
  Users,
  Volume2,
  VolumeX,
  GraduationCap,
  Smartphone,
  ShieldAlert,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import { t } from '../../clinic/copy';
import type { ClinicSettings, ClinicProfile } from '../../clinic/types';
import { RowGroup } from './Visual';
import { clinicColors as c } from './clinicTheme';
import {
  Action,
  Avatar,
  Choice,
  MenuRow,
  Note,
  Section,
  SettingSwitch,
  s,
} from './SettingControls';
import { Reveal } from './motion';
import { useBackGuard, useSettingsTask, type BackGuard, type Patch } from './settingsTask';
import type { Cue } from './useClinicSounds';

export type SettingsChild = 'account' | 'preferences' | 'privacy' | 'roles' | 'audit' | 'feedback';

type Common = {
  settings: ClinicSettings;
  patch: Patch;
  guard: BackGuard;
};
export function SettingsHome({
  settings,
  profile,
  patch,
  guard,
  play,
  unavailable,
  open,
  source,
  calibrate,
  logout,
}: Common & {
  profile: ClinicProfile;
  play: (cue: Cue) => void;
  unavailable: boolean;
  open: (to: SettingsChild, id: string) => void;
  source?: () => void;
  calibrate?: () => void;
  logout: () => Promise<void>;
}) {
  const { language: lang } = settings;
  const vi = lang === 'vi';
  const task = useSettingsTask(lang);
  const [confirm, setConfirm] = useState(false);
  const admin = profile.role === 'admin';
  const role = t(lang, admin ? 'admin' : 'clinician');
  const name = profile.name || profile.email;
  const listenLabel = vi ? 'Nghe thử' : 'Preview';
  const change =
    (key: 'navigationSound' | 'confirmationSound' | 'demoMode') => (value: boolean) => {
      void task.run(key, () => patch({ [key]: value }));
    };
  useBackGuard(guard, () => {
    if (task.pending.current) return true;
    if (confirm) {
      setConfirm(false);
      return true;
    }
    return false;
  });
  const route = (to: SettingsChild, id = 'settings-' + to) => ({
    disabled: task.blocked,
    testID: id,
    onPress: () => open(to, id),
  });
  const signOut = () => {
    if (settings.wipeOnLogout && !confirm) {
      setConfirm(true);
      return;
    }
    void task.run('logout', logout);
  };
  return (
    <View style={s.stack} testID="settings-home">
      <RowGroup>
        <MenuRow
          {...route('account')}
          label={t(lang, 'clinicProfile')}
          detail={[name, role].join(', ')}
        >
          <Avatar name={name} />
          <View style={s.flex}>
            <Text style={s.heading} numberOfLines={2}>
              {name}
            </Text>
            <View style={style.role}>
              <BadgeCheck size={16} color={c.primary} />
              <Text style={s.link}>{role}</Text>
            </View>
          </View>
        </MenuRow>
      </RowGroup>
      <Section label={vi ? 'Âm thanh' : 'Sounds'}>
        <RowGroup>
          <SettingSwitch
            testID="settings-navigation"
            label={vi ? 'Âm điều hướng' : 'Navigation sound'}
            detail={vi ? 'Chuyển trang, mở lịch sử' : 'Navigation and history'}
            icon={Volume2}
            value={settings.navigationSound === true}
            disabled={task.blocked}
            onChange={change('navigationSound')}
            listen={() => play('navigationSound')}
            listenLabel={listenLabel}
          />
          <SettingSwitch
            testID="settings-confirmation"
            label={vi ? 'Âm khi lưu' : 'Save sound'}
            detail={vi ? 'Khi lưu thành công' : 'After a successful save'}
            icon={AudioLines}
            tint="green"
            value={settings.confirmationSound === true}
            disabled={task.blocked}
            onChange={change('confirmationSound')}
            listen={() => play('confirmationSound')}
            listenLabel={listenLabel}
          />
          <View style={style.silent}>
            <VolumeX color={c.muted} size={18} />
            <Text style={[s.detail, s.flex]}>
              {vi
                ? 'Camera luôn im lặng, kể cả khi vào và thoát.'
                : 'Camera stays silent, including on entry and exit.'}
            </Text>
          </View>
        </RowGroup>
        {(task.error?.key === 'navigationSound' || task.error?.key === 'confirmationSound') && (
          <Note kind="error" testID="sound-error">
            {task.error.message}
          </Note>
        )}
        {unavailable && (settings.navigationSound || settings.confirmationSound) && (
          <Note kind="warning" testID="sound-unavailable">
            {vi
              ? 'Chưa phát được âm. Nhấn nút phát để thử lại.'
              : 'Audio unavailable. Tap play to try again.'}
          </Note>
        )}
      </Section>
      <RowGroup>
        <MenuRow
          {...route('preferences')}
          label={vi ? 'Tùy chọn ứng dụng' : 'App preferences'}
          icon={Settings2}
          detail={vi ? 'Ngôn ngữ và chuyển động' : 'Language and motion'}
        />
        <MenuRow
          {...route('privacy')}
          icon={ShieldCheck}
          tint="green"
          label={vi ? 'Dữ liệu và riêng tư' : 'Data and privacy'}
          detail={
            settings.wipeOnLogout
              ? vi
                ? 'Sẽ xóa dữ liệu khi đăng xuất'
                : 'Erasure on sign-out is on'
              : undefined
          }
        />
        {admin && (
          <MenuRow {...route('roles')} icon={Users} label={vi ? 'Phân quyền' : 'Manage roles'} />
        )}
      </RowGroup>
      <RowGroup>
        <SettingSwitch
          testID="settings-training"
          label={t(lang, 'training')}
          icon={GraduationCap}
          tint="orange"
          value={settings.demoMode}
          disabled={task.blocked}
          onChange={change('demoMode')}
          detail={
            vi
              ? 'Ẩn hồ sơ và lịch sử. Đo vẫn khóa.'
              : 'Hide records and history. Measurement stays locked.'
          }
        />
        {source && (
          <MenuRow
            icon={Camera}
            testID="source-settings"
            disabled={task.blocked}
            label={vi ? 'Kiểm tra camera' : 'Camera check'}
            onPress={source}
          />
        )}
        {calibrate && (
          <MenuRow
            icon={SlidersHorizontal}
            testID="technical-calibration"
            disabled={task.blocked}
            label={vi ? 'Công cụ hiệu chỉnh kỹ thuật' : 'Technical calibration tools'}
            onPress={calibrate}
          />
        )}
      </RowGroup>
      {task.error?.key === 'demoMode' && <Note kind="error">{task.error.message}</Note>}
      <RowGroup>
        <MenuRow
          {...route('audit')}
          icon={ClipboardList}
          label={vi ? 'Nhật ký hoạt động' : 'Activity log'}
        />
        <MenuRow
          {...route('feedback', 'open-feedback')}
          icon={MessageSquareText}
          tint="green"
          label={vi ? 'Góp ý và báo lỗi' : 'Feedback and bug reports'}
        />
      </RowGroup>
      <View style={s.section}>
        {settings.wipeOnLogout && (
          <Note icon={ShieldAlert} kind="warning">
            {vi
              ? 'Đăng xuất sẽ xóa hồ sơ, kết quả, logo và cài đặt của tài khoản này trên máy.'
              : 'Signing out erases this account’s records, results, logo and settings from this device.'}
          </Note>
        )}
        {task.error?.key === 'logout' && <Note kind="error">{task.error.message}</Note>}
        {confirm ? (
          <Reveal scrollIntoView>
            <View style={s.sheet}>
              <Text style={s.heading}>
                {vi ? 'Xóa dữ liệu và đăng xuất?' : 'Erase data and sign out?'}
              </Text>
              <Text style={s.detail}>{profile.email}</Text>
              <Text style={s.label}>{vi ? 'Không thể hoàn tác.' : 'This cannot be undone.'}</Text>
              <Action
                testID="logout-cancel"
                label={vi ? 'Ở lại' : 'Stay signed in'}
                onPress={() => setConfirm(false)}
                disabled={task.blocked}
              />
              <Action
                testID="logout-confirm"
                tone="danger"
                label={vi ? 'Xóa và đăng xuất' : 'Erase and sign out'}
                onPress={signOut}
                busy={task.blocked}
              />
            </View>
          </Reveal>
        ) : (
          <Action
            testID="settings-logout"
            tone="plain"
            label={t(lang, 'signOut')}
            icon={LogOut}
            onPress={signOut}
            disabled={task.blocked}
            busy={task.busy === 'logout'}
          />
        )}
      </View>
    </View>
  );
}

export function Preferences({
  settings,
  patch,
  guard,
  systemReduced,
}: Common & { systemReduced: boolean }) {
  const { language: lang, normGroup } = settings;
  const vi = lang === 'vi';
  const task = useSettingsTask(lang);
  useBackGuard(guard, () => task.pending.current);
  const [showNorm, setShowNorm] = useState(false);
  const save = (group: string, partial: Partial<ClinicSettings>) =>
    void task.run(group, () => patch(partial));
  const error = (key: string) =>
    task.error?.key === key ? <Note kind="error">{task.error.message}</Note> : null;
  return (
    <View style={s.stack}>
      <View style={s.sheet}>
        <View style={s.inline}>
          <Languages color={c.primary} size={21} />
          <Text accessibilityRole="header" style={[s.heading, s.flex]}>
            {t(lang, 'language')}
          </Text>
        </View>
        <View style={s.choices}>
          {(['vi', 'en'] as const).map((language) => (
            <Choice
              key={language}
              testID={'language-' + language}
              label={language === 'vi' ? 'Tiếng Việt' : 'English'}
              selected={language === lang}
              disabled={task.blocked}
              onPress={() => {
                if (lang !== language) save('language', { language });
              }}
            />
          ))}
        </View>
        {error('language')}
      </View>
      <RowGroup>
        <SettingSwitch
          testID="settings-motion"
          label={vi ? 'Giảm chuyển động' : 'Reduce motion'}
          icon={Smartphone}
          tint="green"
          detail={
            systemReduced
              ? vi
                ? 'Đang bật theo thiết bị'
                : 'On in device settings'
              : vi
                ? 'Giảm hiệu ứng và xem hướng dẫn từng bước.'
                : 'Limit animations and show step-by-step guides.'
          }
          value={systemReduced || settings.reduceMotion === true}
          disabled={task.blocked || systemReduced}
          onChange={(reduceMotion) => save('motion', { reduceMotion })}
        />
      </RowGroup>
      {error('motion')}
      <View style={s.sheet}>
        <View style={s.inline}>
          <SlidersHorizontal color={c.primary} size={20} />
          <Text style={[s.heading, s.flex]} accessibilityRole="header">
            {t(lang, 'norm')}
          </Text>
        </View>
        <View style={s.section}>
          {(['adult', 'older-adult'] as const).map((group) => (
            <Choice
              key={group}
              testID={'norm-' + group}
              label={t(lang, group === 'adult' ? 'adult' : 'older')}
              selected={normGroup === group}
              disabled={task.blocked}
              onPress={() => {
                if (normGroup !== group) save('norm', { normGroup: group });
              }}
            />
          ))}
        </View>
        {error('norm')}
        <Action
          tone="plain"
          testID="norm-info"
          icon={showNorm ? ChevronUp : ChevronDown}
          label={
            showNorm
              ? vi
                ? 'Thu gọn'
                : 'Show less'
              : vi
                ? 'Mốc này dùng làm gì?'
                : 'What is this for?'
          }
          onPress={() => setShowNorm(!showNorm)}
        />
        {showNorm && (
          <Reveal scrollIntoView>
            <Note>{t(lang, 'normLegend')}</Note>
          </Reveal>
        )}
      </View>
    </View>
  );
}
const style = StyleSheet.create({
  role: { flexDirection: 'row', gap: 5, alignItems: 'center', marginTop: 3, flexWrap: 'wrap' },
  silent: {
    backgroundColor: '#F7F9FE',
    flexDirection: 'row',
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 9,
  },
});
