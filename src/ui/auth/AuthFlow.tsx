import { BrandIcon, faces } from '../clinic/Visual';
import { useEffect, useRef, useState } from 'react';
import { emailError, passwordError, registerInputError } from '../../auth/policy';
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
  useWindowDimensions,
  View,
} from 'react-native';
import { authMessage } from '../../auth/language';
import { useAuth } from '../../auth/AuthProvider';
import { cameraColors, CameraButton } from '../components/CameraUI';
import ClinicApp from '../clinic/ClinicApp';

type Mode = 'login' | 'register' | 'reset';

export function AuthFlow() {
  const auth = useAuth();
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
        <ClinicApp key={auth.uid} />
      </View>
    );
  }

  // Unmount credential fields as soon as the account gate changes.
  return <AccountForm key={auth.gate.status} />;
}

function AccountForm() {
  const auth = useAuth();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 300;
  const en = auth.language === 'en';
  const text = (vi: string, english: string) => (en ? english : vi);
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const scroll = useRef<ScrollView>(null);
  // Attribute only a known local validation message to a field. A failed
  // sign-in must never imply which credential was incorrect.
  const problem = auth.gate.status === 'signed-out' ? auth.error : null;
  const fieldError = !problem
    ? null
    : problem === emailError(email)
      ? 'email'
      : mode !== 'reset' && problem === passwordError(password)
        ? 'password'
        : mode === 'register' && problem === registerInputError(email, password, confirm)
          ? 'confirm'
          : null;
  const message = problem ? authMessage(auth.language, problem) : undefined;
  useEffect(() => {
    if ((auth.error && !fieldError) || auth.info)
      scroll.current?.scrollTo({ y: 0, animated: false });
  }, [auth.error, auth.info, fieldError]);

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
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandRow}>
          <BrandIcon />
          <Text style={styles.brand} accessibilityLabel="Vestibular Screening Aid">
            {narrow ? 'VSA' : 'Vestibular Screening Aid'}
          </Text>
          <TextLink
            label={en ? 'Tiếng Việt' : 'English'}
            onPress={() => auth.changeLanguage(en ? 'vi' : 'en')}
          />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.lead}>
          {text('Hồ sơ bệnh nhân lưu trên thiết bị này.', 'Patient records stay on this device.')}
        </Text>
        <View style={styles.form}>
          {notice && <Text style={styles.notice}>{authMessage(auth.language, notice)}</Text>}
          {auth.error && !fieldError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {authMessage(auth.language, auth.error)}
            </Text>
          )}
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
                error={fieldError === 'email' ? message : undefined}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoComplete="email"
                testID="auth-email"
              />
              {mode !== 'reset' && (
                <Field
                  label={text('Mật khẩu', 'Password')}
                  value={password}
                  error={fieldError === 'password' ? message : undefined}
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
                  error={fieldError === 'confirm' ? message : undefined}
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
  error,
  label,
  value,
  onChangeText,
  secureTextEntry = false,
  keyboardType = 'default',
  autoComplete,
  testID,
}: {
  error?: string;
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address';
  autoComplete?: 'email' | 'password' | 'new-password';
  testID: string;
}) {
  const auth = useAuth();
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (error) input.current?.focus();
  }, [error]);
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(next) => {
          if (auth.error) auth.clearMessages();
          onChangeText(next);
        }}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        accessibilityLabel={label}
        testID={testID}
        style={[styles.input, error ? styles.invalid : null]}
        placeholderTextColor={cameraColors.muted}
      />
      {error && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID={testID + '-error'}
          style={styles.fieldError}
        >
          {error}
        </Text>
      )}
    </View>
  );
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      style={{ minWidth: 48, minHeight: 48, justifyContent: 'center' }}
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
    padding: 16,
    borderRadius: 16,
    marginTop: 16,
  },
  title: { fontSize: 28, fontFamily: faces.bold, color: cameraColors.ink, lineHeight: 38 },
  lead: {
    marginTop: 5,
    fontFamily: faces.regular,
    color: cameraColors.muted,
    fontSize: 15,
    lineHeight: 23,
  },
  body: { fontFamily: faces.regular, color: cameraColors.ink, fontSize: 16, lineHeight: 24 },
  stack: { gap: 10 },
  label: { color: cameraColors.ink, fontSize: 14, fontFamily: faces.semi, marginBottom: 7 },
  invalid: { borderColor: cameraColors.danger },
  fieldError: { fontFamily: faces.regular, fontSize: 14, color: cameraColors.danger, marginTop: 6 },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: cameraColors.border,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontFamily: faces.regular,
    fontSize: 16,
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
