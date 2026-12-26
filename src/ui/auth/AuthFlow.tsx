import { BrandIcon, Hero, faces } from '../clinic/Visual';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { authMessage } from '../../auth/language';
import { useAuth } from '../../auth/AuthProvider';
import { cameraColors, CameraButton } from '../components/CameraUI';
import ClinicApp from '../clinic/ClinicApp';

type Mode = 'login' | 'register' | 'reset';

export function AuthFlow() {
  const auth = useAuth();
  const en = auth.language === 'en';
  const text = (vi: string, english: string) => (en ? english : vi);
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  if (auth.booting) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={cameraColors.primary} />
      </View>
    );
  }

  if (auth.gate.status === 'ready') {
    return (
      <View
        style={styles.ready}
        onStartShouldSetResponderCapture={() => {
          auth.markActivity();
          return false;
        }}
      >
        <ClinicApp />
      </View>
    );
  }

  const notice = auth.gate.status === 'signed-out' ? auth.gate.notice : null;
  const title =
    auth.gate.status === 'unconfigured'
      ? text('Chưa gửi được email', 'Sign-in is unavailable')
      : auth.gate.status === 'verify-email'
        ? text('Xác nhận email', 'Verify your email')
        : auth.gate.status === 'biometric-lock'
          ? text('Đăng nhập nhanh', 'Quick sign-in')
          : mode === 'register'
            ? text('Tạo tài khoản', 'Create account')
            : mode === 'reset'
              ? text('Đặt lại mật khẩu', 'Reset password')
              : text('Đăng nhập', 'Sign in');

  const submit = () => {
    if (mode === 'register') return auth.register(email, password, confirm);
    if (mode === 'reset') return auth.sendReset(email);
    return auth.login(email, password);
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <BrandIcon />
          <Text style={styles.brand}>Vestibular Screening Aid</Text>
          <TextLink
            label={en ? 'Tiếng Việt' : 'English'}
            onPress={() => auth.changeLanguage(en ? 'vi' : 'en')}
          />
        </View>
        <Hero
          title={title}
          kicker={text('PHÒNG KHÁM', 'CLINIC WORKSPACE')}
          detail={text(
            'Hồ sơ bệnh nhân lưu trên thiết bị này.',
            'Patient records stay on this device.',
          )}
        />
        <View style={styles.form}>
          {notice && <Text style={styles.notice}>{authMessage(auth.language, notice)}</Text>}
          {auth.error && <Text style={styles.error}>{authMessage(auth.language, auth.error)}</Text>}
          {auth.info && <Text style={styles.notice}>{authMessage(auth.language, auth.info)}</Text>}

          {auth.gate.status === 'unconfigured' && (
            <Text style={styles.body}>
              {text(
                'Chưa kết nối được dịch vụ tài khoản.',
                'Could not connect to the account service.',
              )}
            </Text>
          )}

          {auth.gate.status === 'verify-email' && (
            <View style={styles.stack}>
              <Text style={styles.body}>
                {text(
                  `Mở liên kết đã gửi tới ${auth.email}, rồi quay lại đây.`,
                  `Open the link sent to ${auth.email}, then return here.`,
                )}
              </Text>
              <CameraButton
                title={
                  auth.busy
                    ? text('Đang kiểm tra…', 'Checking')
                    : text('Tôi đã xác nhận', 'I verified my email')
                }
                onPress={() => void auth.refreshVerification()}
                disabled={auth.busy}
              />
              <CameraButton
                title={text('Gửi lại email', 'Resend email')}
                tone="secondary"
                onPress={() => void auth.resendVerification()}
                disabled={auth.busy}
              />
              <CameraButton
                title={text('Đăng xuất', 'Sign out')}
                tone="secondary"
                onPress={() => void auth.logout()}
                disabled={auth.busy}
              />
            </View>
          )}

          {auth.gate.status === 'biometric-lock' && (
            <View style={styles.stack}>
              <Text style={styles.body}>
                {text(
                  'Dùng sinh trắc học của máy hoặc đăng nhập bằng mật khẩu.',
                  'Unlock with your device biometrics or sign in with your password.',
                )}
              </Text>
              <CameraButton
                title={
                  auth.busy
                    ? text('Đang chờ…', 'Waiting')
                    : text('Dùng vân tay hoặc khuôn mặt', 'Use fingerprint or face')
                }
                onPress={() => void auth.unlockWithBiometric()}
                disabled={auth.busy}
              />
              <CameraButton
                title={text('Dùng mật khẩu', 'Use password')}
                tone="secondary"
                onPress={() => void auth.logout()}
                disabled={auth.busy}
              />
            </View>
          )}

          {auth.gate.status === 'signed-out' && (
            <View style={styles.stack}>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoComplete="email"
                testID="auth-email"
              />
              {mode !== 'reset' && (
                <Field
                  label={text('Mật khẩu', 'Password')}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete={mode === 'register' ? 'new-password' : 'password'}
                  testID="auth-password"
                />
              )}
              {mode === 'register' && (
                <Field
                  label={text('Nhập lại mật khẩu', 'Repeat password')}
                  value={confirm}
                  onChangeText={setConfirm}
                  secureTextEntry
                  autoComplete="new-password"
                  testID="auth-confirm"
                />
              )}
              <CameraButton
                title={
                  auth.busy
                    ? text('Đang gửi…', 'Sending')
                    : mode === 'register'
                      ? text('Tạo tài khoản', 'Create account')
                      : mode === 'reset'
                        ? text('Gửi liên kết đặt lại', 'Send reset link')
                        : text('Đăng nhập', 'Sign in')
                }
                onPress={() => void submit()}
                disabled={auth.busy}
                testID="auth-submit"
              />
              {mode === 'login' && (
                <TextLink
                  label={text('Quên mật khẩu', 'Forgot password')}
                  onPress={() => {
                    auth.clearMessages();
                    setMode('reset');
                  }}
                />
              )}
              <TextLink
                label={
                  mode === 'register'
                    ? text('Đã có tài khoản? Đăng nhập', 'Already registered? Sign in')
                    : text('Chưa có tài khoản? Đăng ký', 'Need an account? Register')
                }
                onPress={() => {
                  auth.clearMessages();
                  setMode(mode === 'register' ? 'login' : 'register');
                }}
              />
              {mode === 'reset' && (
                <TextLink
                  label={text('Quay lại đăng nhập', 'Back to sign-in')}
                  onPress={() => {
                    auth.clearMessages();
                    setMode('login');
                  }}
                />
              )}
            </View>
          )}
        </View>
        <Text style={styles.footnote}>
          {text(
            'Bản thử nghiệm chỉ hỗ trợ sàng lọc.',
            'Research prototype for screening support only.',
          )}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  secureTextEntry = false,
  keyboardType = 'default',
  autoComplete,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address';
  autoComplete?: 'email' | 'password' | 'new-password';
  testID: string;
}) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        accessibilityLabel={label}
        testID={testID}
        style={styles.input}
        placeholderTextColor={cameraColors.muted}
      />
    </View>
  );
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      style={{ minHeight: 44, justifyContent: 'center' }}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
    >
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const topInset = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 28) : 48;

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: cameraColors.background,
  },
  ready: { flex: 1, backgroundColor: cameraColors.background },
  accountBar: {
    paddingTop: topInset,
    paddingHorizontal: 22,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: cameraColors.background,
  },
  accountEmail: { flex: 1, color: cameraColors.muted, fontSize: 14 },
  signOut: { paddingVertical: 8, paddingHorizontal: 4 },
  signOutText: { color: cameraColors.primary, fontSize: 15, fontWeight: '700' },
  offer: {
    marginHorizontal: 22,
    marginBottom: 8,
    padding: 16,
    borderRadius: 18,
    backgroundColor: cameraColors.soft,
    gap: 10,
  },
  offerTitle: { color: cameraColors.ink, fontSize: 16, fontWeight: '700', lineHeight: 22 },
  screen: { flex: 1, backgroundColor: cameraColors.background },
  content: {
    padding: 18,
    paddingTop: topInset + 8,
    paddingBottom: 44,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  brand: { flex: 1, color: cameraColors.ink, fontFamily: faces.bold, fontSize: 15, lineHeight: 20 },
  form: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: cameraColors.border,
    padding: 20,
    borderRadius: 20,
    marginTop: 16,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.8,
    color: cameraColors.primary,
    marginBottom: 14,
  },
  title: { fontSize: 34, fontWeight: '800', color: cameraColors.ink, lineHeight: 42 },
  lead: { marginTop: 12, color: cameraColors.muted, fontSize: 16, lineHeight: 24 },
  body: { color: cameraColors.ink, fontSize: 16, lineHeight: 24 },
  stack: { gap: 10 },
  label: { color: cameraColors.ink, fontSize: 14, fontFamily: faces.semi, marginBottom: 7 },
  input: {
    borderWidth: 1,
    borderColor: cameraColors.border,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 17,
    color: cameraColors.ink,
  },
  link: { color: cameraColors.primary, fontSize: 14, fontFamily: faces.semi },
  error: { marginBottom: 16, color: cameraColors.danger, fontSize: 15, lineHeight: 22 },
  notice: { marginBottom: 16, color: cameraColors.ink, fontSize: 15, lineHeight: 22 },
  footnote: {
    marginTop: 18,
    textAlign: 'center',
    fontFamily: faces.regular,
    color: cameraColors.muted,
    fontSize: 13,
    lineHeight: 20,
  },
});
