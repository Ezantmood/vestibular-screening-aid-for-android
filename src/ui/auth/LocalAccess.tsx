import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Fingerprint, HardDrive, LogOut, RefreshCw, ShieldAlert } from 'lucide-react-native';
import { useAuth } from '../../auth/AuthProvider';
import { authMessage } from '../../auth/language';
import { t } from '../../clinic/copy';
import type { Lang } from '../../clinic/types';
import { Action, Mark, Note, s } from '../clinic/SettingControls';
import { Reveal } from '../clinic/motion';
import { AccessFrame } from './AccessFrame';

export function RecordsLocked({ retry }: { retry: () => void }) {
  const auth = useAuth();
  const lang = auth.language;
  const vi = lang === 'vi';
  return (
    <AccessFrame
      title={vi ? 'Chưa mở được hồ sơ' : 'Records unavailable'}
      icon={ShieldAlert}
      language={false}
      caution
    >
      <View style={s.sheet} testID="records-locked">
        <View style={s.inline}>
          <HardDrive color="#465A7D" size={20} />
          <Text style={[s.label, s.flex]}>
            {vi
              ? 'Ứng dụng không ghi đè hồ sơ đã mã hóa.'
              : 'The app will not overwrite your encrypted records.'}
          </Text>
        </View>
        <Text style={s.detail}>
          {vi
            ? 'Mở khóa điện thoại và kiểm tra dung lượng trống.'
            : 'Unlock your phone and check the available storage.'}
        </Text>
        <Action
          testID="records-retry"
          icon={RefreshCw}
          label={t(lang, 'vaultRetry')}
          onPress={retry}
        />
        <Note kind="warning">
          {vi
            ? 'Nếu vẫn lỗi, liên hệ quản trị viên trước khi xóa dữ liệu hoặc gỡ ứng dụng.'
            : 'If this continues, contact your administrator before clearing data or uninstalling.'}
        </Note>
        <Action
          testID="records-signout"
          icon={LogOut}
          label={t(lang, 'signOut')}
          tone="plain"
          onPress={() => void auth.logout()}
        />
      </View>
    </AccessFrame>
  );
}

export function QuickSignInOffer({ lang }: { lang: Lang }) {
  const auth = useAuth();
  const vi = lang === 'vi';
  const lock = useRef(false);
  const [choice, setChoice] = useState<'enable' | 'later' | null>(null);
  const [attempted, setAttempted] = useState<'enable' | 'later' | null>(null);
  const busy = !!choice || auth.busy;
  async function choose(enable: boolean) {
    if (lock.current || busy) return;
    lock.current = true;
    setChoice(enable ? 'enable' : 'later');
    setAttempted(enable ? 'enable' : 'later');
    try {
      if (enable) await auth.enableBiometric();
      else await auth.dismissBiometricPrompt();
    } finally {
      lock.current = false;
      setChoice(null);
    }
  }
  if (!auth.biometricOfferVisible) {
    return attempted === 'enable' && !busy && !auth.error ? (
      <Note kind="success" testID="quick-saved">
        {vi ? 'Đã bật đăng nhập nhanh.' : 'Quick sign-in is on.'}
      </Note>
    ) : null;
  }
  return (
    <Reveal>
      <View style={s.sheet} testID="quick-offer">
        <View style={s.inline}>
          <Mark icon={Fingerprint} />
          <Text style={[s.label, s.flex]}>{t(lang, 'biometricTitle')}</Text>
        </View>
        <Text style={s.detail}>
          {vi
            ? 'Chỉ mở lại phiên còn hiệu lực trên máy này.'
            : 'Only for reopening an active session on this device.'}
        </Text>
        {attempted && !!auth.error && (
          <Note kind="error" testID="quick-error">
            {authMessage(lang, auth.error)}
          </Note>
        )}
        <Action
          testID="quick-enable"
          label={t(lang, 'biometricYes')}
          busy={choice === 'enable'}
          disabled={busy}
          onPress={() => void choose(true)}
        />
        <Action
          testID="quick-later"
          label={t(lang, 'biometricLater')}
          tone="plain"
          busy={choice === 'later'}
          disabled={busy}
          onPress={() => void choose(false)}
        />
      </View>
    </Reveal>
  );
}
