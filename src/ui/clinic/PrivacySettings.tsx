import { Text, View } from 'react-native';
import { HardDrive, ShieldCheck, Trash2 } from 'lucide-react-native';
import { t } from '../../clinic/copy';
import type { ClinicSettings } from '../../clinic/types';
import { Mark, Note, Section, SettingSwitch, s } from './SettingControls';
import { RowGroup } from './Visual';
import { useBackGuard, useSettingsTask, type BackGuard, type Patch } from './settingsTask';

export function PrivacySettings({
  settings,
  patch,
  guard,
}: {
  settings: ClinicSettings;
  patch: Patch;
  guard: BackGuard;
}) {
  const { language: lang, wipeOnLogout } = settings;
  const vi = lang === 'vi';
  const task = useSettingsTask(lang);
  useBackGuard(guard, () => task.pending.current);
  return (
    <View style={s.stack}>
      <View style={s.sheet}>
        <View style={s.inline}>
          <Mark icon={HardDrive} tint="green" />
          <View style={s.flex}>
            <Text style={s.heading}>{vi ? 'Hồ sơ trên máy' : 'On-device records'}</Text>
            <Text style={s.detail}>
              {vi ? 'Xem ngoại tuyến sau khi đăng nhập.' : 'Available offline after sign-in.'}
            </Text>
          </View>
        </View>
        <Note kind="success" icon={ShieldCheck}>
          {t(lang, 'nothingUploaded')}
        </Note>
      </View>
      <Section label={vi ? 'Khi đăng xuất' : 'On sign-out'}>
        <RowGroup>
          <SettingSwitch
            testID="settings-wipe"
            icon={Trash2}
            tint="red"
            label={vi ? 'Xóa dữ liệu trên máy' : 'Erase on-device data'}
            value={wipeOnLogout}
            detail={
              vi
                ? 'Chỉ áp dụng cho tài khoản này. Ứng dụng sẽ hỏi lại trước khi xóa.'
                : 'This account only. You will be asked to confirm before erasure.'
            }
            disabled={task.blocked}
            onChange={(value) => void task.run('wipe', () => patch({ wipeOnLogout: value }))}
          />
        </RowGroup>
        {wipeOnLogout && (
          <Note testID="wipe-warning" kind="warning">
            {vi
              ? 'Sẽ xóa hồ sơ, kết quả, cài đặt và logo trên máy khi xác nhận đăng xuất.'
              : 'Confirming sign-out erases records, results, settings and the logo on this device.'}
          </Note>
        )}
        {task.error?.key === 'wipe' && <Note kind="error">{task.error.message}</Note>}
      </Section>
    </View>
  );
}
