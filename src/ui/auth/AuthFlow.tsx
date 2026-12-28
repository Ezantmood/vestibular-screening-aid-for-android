import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Check,
  Fingerprint,
  KeyRound,
  LogOut,
  MailCheck,
  RefreshCw,
  Unplug,
} from 'lucide-react-native';
import { authMessage } from '../../auth/language';
import { useAuth } from '../../auth/AuthProvider';
import ClinicApp from '../clinic/ClinicApp';
import { ReducedMotion, useSystemMotionPreference } from '../clinic/motion';
import { Action, Note, s } from '../clinic/SettingControls';
import { clinicColors as c } from '../clinic/clinicTheme';
import { Credentials } from './Credentials';
import { AccessFrame, AccessLoading } from './AccessFrame';

export function AuthFlow() {
  const auth = useAuth();
  if (auth.booting)
    return (
      <AccessLoading
        label={auth.language === 'vi' ? 'Đang kiểm tra phiên…' : 'Checking session…'}
      />
    );
  if (auth.gate.status === 'ready') {
    return (
      <View
        style={styles.ready}
        onStartShouldSetResponderCapture={() => {
          auth.markActivity();
          return false;
        }}
      >
        <ClinicApp key={auth.uid} />
      </View>
    );
  }
  // Switching gates unmounts earlier credentials, even while a request finishes.
  return <AccountGate key={auth.gate.status} />;
}

function AccountGate() {
  const auth = useAuth();
  const reduce = useSystemMotionPreference();
  const vi = auth.language === 'vi';
  const gate = auth.gate;
  return (
    <ReducedMotion.Provider value={reduce}>
      {gate.status === 'signed-out' ? (
        <Credentials notice={gate.notice} />
      ) : gate.status === 'unconfigured' ? (
        <AccessFrame
          title={vi ? 'Chưa thể đăng nhập' : 'Sign-in unavailable'}
          icon={Unplug}
          caution
        >
          <View style={s.sheet} testID="auth-unavailable">
            <Text style={s.label}>
              {vi ? 'Dịch vụ tài khoản chưa sẵn sàng.' : 'Account service unavailable.'}
            </Text>
            <Text style={s.detail}>
              {vi
                ? 'Liên hệ quản trị viên để kiểm tra bản cài đặt.'
                : 'Ask your administrator to check this installation.'}
            </Text>
          </View>
        </AccessFrame>
      ) : (
        <Unlock verify={gate.status === 'verify-email'} />
      )}
    </ReducedMotion.Provider>
  );
}

type Request = 'verify' | 'resend' | 'unlock' | 'exit';

function Unlock({ verify }: { verify: boolean }) {
  const auth = useAuth();
  const vi = auth.language === 'vi';
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef(false);
  const busy = !!request || auth.busy;
  async function run(action: Request) {
    if (busy || pending.current) return;
    pending.current = true;
    setRequest(action);
    try {
      if (action === 'verify') await auth.refreshVerification();
      else if (action === 'resend') await auth.resendVerification();
      else if (action === 'unlock') await auth.unlockWithBiometric();
      else await auth.logout();
    } finally {
      pending.current = false;
      setRequest(null);
    }
  }
  const emailLabels = {
    verify:
      request === 'verify'
        ? vi
          ? 'Đang kiểm tra…'
          : 'Checking…'
        : vi
          ? 'Tôi đã xác nhận'
          : 'I verified my email',
    resend:
      request === 'resend'
        ? vi
          ? 'Đang gửi…'
          : 'Sending…'
        : vi
          ? 'Gửi lại email'
          : 'Resend email',
  };
  const verifyButton = (
    <Action
      key="verify"
      testID="auth-verify"
      label={emailLabels.verify}
      busy={request === 'verify'}
      disabled={busy}
      tone={auth.verificationUnsent ? 'plain' : 'primary'}
      icon={Check}
      onPress={() => void run('verify')}
    />
  );
  const resendButton = (
    <Action
      key="resend"
      testID="auth-resend"
      label={emailLabels.resend}
      busy={request === 'resend'}
      disabled={busy}
      tone={auth.verificationUnsent ? 'primary' : 'plain'}
      icon={RefreshCw}
      onPress={() => void run('resend')}
    />
  );
  const title = verify
    ? vi
      ? 'Xác nhận email'
      : 'Verify email'
    : vi
      ? 'Đăng nhập nhanh'
      : 'Quick sign-in';
  return (
    <AccessFrame
      title={title}
      icon={verify ? MailCheck : Fingerprint}
      message={auth.error ?? auth.info}
    >
      <View style={s.sheet} testID={verify ? 'auth-verification' : 'auth-locked'}>
        {verify ? (
          <View style={s.section}>
            {!!auth.email && (
              <Text style={s.label} selectable>
                {auth.email}
              </Text>
            )}
            {!auth.error && !auth.verificationUnsent && (
              <Text style={s.detail}>
                {vi
                  ? 'Mở liên kết trong email, rồi quay lại đây.'
                  : 'Open the link in your email, then come back here.'}
              </Text>
            )}
          </View>
        ) : (
          <Text style={s.detail}>
            {vi
              ? 'Chọn cách mở lại phiên trên máy này.'
              : 'Choose how to reopen this session on your device.'}
          </Text>
        )}
        {auth.error && (
          <Note testID="auth-error" kind="error">
            {authMessage(auth.language, auth.error)}
          </Note>
        )}
        {auth.info && (
          <Note testID="auth-info" kind="success">
            {authMessage(auth.language, auth.info)}
          </Note>
        )}
        {verify ? (
          auth.verificationUnsent ? (
            [resendButton, verifyButton]
          ) : (
            [verifyButton, resendButton]
          )
        ) : (
          <Action
            testID="auth-unlock"
            label={
              request === 'unlock'
                ? vi
                  ? 'Đang chờ…'
                  : 'Waiting…'
                : vi
                  ? 'Dùng vân tay hoặc khuôn mặt'
                  : 'Use fingerprint or face'
            }
            busy={request === 'unlock'}
            disabled={busy}
            icon={Fingerprint}
            onPress={() => void run('unlock')}
          />
        )}
        <Action
          testID="auth-exit"
          label={verify ? (vi ? 'Đăng xuất' : 'Sign out') : vi ? 'Dùng mật khẩu' : 'Use password'}
          tone="plain"
          icon={verify ? LogOut : KeyRound}
          busy={request === 'exit'}
          disabled={busy}
          onPress={() => void run('exit')}
        />
      </View>
    </AccessFrame>
  );
}

const styles = StyleSheet.create({ ready: { flex: 1, backgroundColor: c.background } });
