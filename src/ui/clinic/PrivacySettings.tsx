import { useState } from 'react';
import { Text, View } from 'react-native';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  HardDrive,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import { t } from '../../clinic/copy';
import { backUpSample, restoreSample, type SAMPLE_BACKUP } from '../../clinic/sampleBackup';
import type { ClinicSettings } from '../../clinic/types';
import { Action, Mark, Note, Section, SettingSwitch, s } from './SettingControls';
import { RowGroup } from './Visual';
import { Reveal } from './motion';
import { useBackGuard, useSettingsTask, type BackGuard, type Patch } from './settingsTask';

export function PrivacySettings({
  settings,
  uid,
  patch,
  guard,
}: {
  settings: ClinicSettings;
  uid: string;
  patch: Patch;
  guard: BackGuard;
}) {
  const { language: lang, cloudBackup, wipeOnLogout } = settings;
  const vi = lang === 'vi';
  const task = useSettingsTask(lang);
  const [sample, setSample] = useState<typeof SAMPLE_BACKUP | null>(null);
  const [notice, setNotice] = useState<'sampleSaved' | 'sampleMissing' | null>(null);
  useBackGuard(guard, () => task.pending.current);
  function transfer(operation: 'backup' | 'restore') {
    if (!cloudBackup || task.pending.current) return;
    setSample(null);
    setNotice(null);
    void task.run(
      operation,
      async () => {
        if (operation === 'backup') {
          await backUpSample(uid);
          setNotice('sampleSaved');
        } else {
          const restored = await restoreSample(uid);
          if (restored) setSample(restored);
          else setNotice('sampleMissing');
        }
      },
      t(lang, 'sampleFailed'),
    );
  }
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
      <Section label={vi ? 'Sao lưu thử' : 'Try a backup'}>
        <RowGroup>
          <SettingSwitch
            testID="settings-backup"
            label={t(lang, 'sampleBackup')}
            icon={Cloud}
            detail={
              vi
                ? 'Chỉ dùng mẫu có sẵn. Hồ sơ và video không được tải lên.'
                : 'Only the built-in example. No records or videos are uploaded.'
            }
            value={cloudBackup}
            disabled={task.blocked}
            onChange={(value) => {
              setNotice(null);
              setSample(null);
              void task.run('cloud', () => patch({ cloudBackup: value }));
            }}
          />
          {cloudBackup && (
            <Reveal scrollIntoView>
              <View style={{ padding: 14, gap: 10, backgroundColor: 'white' }}>
                <Action
                  testID="backup-save"
                  icon={CloudUpload}
                  label={t(lang, 'sampleSave')}
                  busy={task.busy === 'backup'}
                  disabled={task.blocked}
                  onPress={() => transfer('backup')}
                />
                <Action
                  testID="backup-restore"
                  icon={CloudDownload}
                  tone="plain"
                  label={t(lang, 'sampleRestore')}
                  busy={task.busy === 'restore'}
                  disabled={task.blocked}
                  onPress={() => transfer('restore')}
                />
                {notice && (
                  <Note testID="backup-notice" kind={notice === 'sampleSaved' ? 'success' : 'info'}>
                    {t(lang, notice)}
                  </Note>
                )}
                {sample && (
                  <>
                    <Note testID="backup-result" kind="success">
                      {t(lang, 'sampleResult')}
                    </Note>
                    <Text style={s.detail}>
                      {'Pursuit ' +
                        sample.pursuit / 100 +
                        '   /   Saccade ' +
                        sample.saccade +
                        ' ms'}
                    </Text>
                  </>
                )}
              </View>
            </Reveal>
          )}
        </RowGroup>
        {task.error && task.error.key !== 'wipe' && (
          <Note testID="backup-error" kind="error">
            {task.error.message}
          </Note>
        )}
      </Section>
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
