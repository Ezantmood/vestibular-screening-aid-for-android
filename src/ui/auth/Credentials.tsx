import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextInput,
} from 'react-native';
import { ArrowRight, KeyRound, MailCheck, Mail, PencilLine, UserPlus } from 'lucide-react-native';
import { useAuth } from '../../auth/AuthProvider';
import { authMessage, registrationSessionError } from '../../auth/language';
import { emailError, normalizeEmail, passwordError, registerInputError } from '../../auth/policy';
import { useAndroidBack } from '../clinic/navigation';
import { Action, Note, s } from '../clinic/SettingControls';
import { AccessFrame } from './AccessFrame';
import { AccessField } from './AccessField';

type Mode = 'login' | 'register' | 'reset';

export function Credentials({ notice }: { notice: string | null }) {
  const auth = useAuth();
  const vi = auth.language === 'vi';
  const text = (vn: string, en: string) => (vi ? vn : en);
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState<'password' | 'confirm' | null>(null);
  const emailInput = useRef<TextInput>(null);
  const passwordInput = useRef<TextInput>(null);
  const confirmInput = useRef<TextInput>(null);
  const pending = useRef(false);
  const register = mode === 'register';
  const reset = mode === 'reset';
  const login = text('Đăng nhập', 'Sign in');
  const create = text('Tạo tài khoản', 'Create account');
  const switchMode = (next: Mode) => {
    if (auth.busy || pending.current) return;
    Keyboard.dismiss();
    auth.clearMessages();
    setVisible(null);
    setPassword('');
    setConfirm('');
    setMode(next);
  };
  const back = mode === 'login' ? undefined : () => switchMode('login');
  useAndroidBack(back);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setVisible(null);
    });
    return () => sub.remove();
  }, []);

  // Only local format issues point to a specific field. Never single out a
  // credential when the account service rejects a sign-in.
  const problem = auth.error;
  const field = !problem
    ? null
    : problem === emailError(email)
      ? 'email'
      : !reset && (register || !password) && problem === passwordError(password)
        ? 'password'
        : register && problem === registerInputError(email, password, confirm)
          ? 'confirm'
          : null;
  const issue = problem ? authMessage(auth.language, problem) : undefined;
  const change = (setter: (value: string) => void) => (value: string) => {
    if (auth.error) auth.clearMessages();
    setter(value);
  };
  async function submit() {
    if (auth.busy || pending.current) return;
    pending.current = true;
    setVisible(null);
    try {
      if (register) await auth.register(email, password, confirm);
      else if (reset) await auth.sendReset(email);
      else await auth.login(email, password);
    } finally {
      pending.current = false;
    }
  }
  if (register && problem === registrationSessionError)
    return (
      <AccessFrame
        key="created"
        title={text('Đã tạo tài khoản', 'Account created')}
        back={back}
        icon={UserPlus}
      >
        <View style={s.sheet} testID="auth-created">
          <Note kind="warning">{authMessage(auth.language, problem)}</Note>
          <Action
            testID="auth-created-login"
            label={text('Về đăng nhập', 'Return to sign-in')}
            onPress={() => switchMode('login')}
            icon={ArrowRight}
          />
        </View>
      </AccessFrame>
    );
  if (reset && auth.info)
    return (
      <AccessFrame
        key="sent"
        title={text('Kiểm tra hộp thư', 'Check your inbox')}
        icon={MailCheck}
        back={back}
      >
        <View style={s.sheet} testID="auth-reset-sent">
          <Text style={s.label} selectable>
            {normalizeEmail(email)}
          </Text>
          <Text style={s.detail} accessibilityLiveRegion="polite">
            {authMessage(auth.language, auth.info)}
          </Text>
          <Action
            testID="auth-reset-return"
            label={text('Về đăng nhập', 'Return to sign-in')}
            onPress={() => switchMode('login')}
            icon={ArrowRight}
          />
          <Action
            testID="auth-reset-edit"
            tone="plain"
            label={text('Đổi email hoặc gửi lại', 'Change email or resend')}
            icon={PencilLine}
            onPress={() => switchMode('reset')}
          />
        </View>
      </AccessFrame>
    );
  const title = register ? create : reset ? text('Đặt lại mật khẩu', 'Reset password') : login;
  const ready = register && !passwordError(password);
  const matched = !!confirm && confirm === password;
  const forgot = (
    <Pressable
      testID="auth-forgot"
      android_disableSound
      accessibilityRole="button"
      accessibilityState={{ disabled: auth.busy }}
      disabled={auth.busy}
      onPress={() => switchMode('reset')}
      style={({ pressed }) => [styles.forgot, pressed && s.pressed]}
    >
      <Text style={s.link}>{text('Quên mật khẩu', 'Forgot password')}</Text>
    </Pressable>
  );
  return (
    <AccessFrame
      key={mode}
      title={title}
      icon={register ? UserPlus : reset ? KeyRound : undefined}
      back={back}
      message={field ? null : problem}
    >
      {mode === 'login' && !!notice && !problem && (
        <Note kind="warning" testID="auth-notice">
          {authMessage(auth.language, notice)}
        </Note>
      )}
      <View style={s.sheet} testID={'auth-' + mode + '-form'}>
        {!!issue && !field && (
          <Note kind="error" testID="auth-error">
            {issue}
          </Note>
        )}
        {reset && (
          <Text style={s.detail}>
            {text(
              'Nhập email đã đăng ký để nhận liên kết đặt lại.',
              'Enter your registered email for a reset link.',
            )}
          </Text>
        )}
        <AccessField
          name="email"
          input={emailInput}
          next={reset ? undefined : passwordInput}
          value={email}
          change={change(setEmail)}
          error={field === 'email' ? issue : undefined}
          submit={submit}
        />
        {!reset && (
          <AccessField
            name="password"
            input={passwordInput}
            next={register ? confirmInput : undefined}
            value={password}
            change={change(setPassword)}
            submit={submit}
            register={register}
            error={field === 'password' ? issue : undefined}
            action={register ? undefined : forgot}
            visible={visible === 'password'}
            toggle={() => setVisible(visible === 'password' ? null : 'password')}
            hint={
              register
                ? ready
                  ? text('Đủ điều kiện', 'Requirements met')
                  : text(
                      'Ít nhất 8 ký tự, có chữ và số.',
                      'Use at least 8 characters, including a letter and a number.',
                    )
                : undefined
            }
            valid={ready}
          />
        )}
        {register && (
          <AccessField
            name="confirm"
            input={confirmInput}
            value={confirm}
            change={change(setConfirm)}
            submit={submit}
            register
            error={field === 'confirm' ? issue : undefined}
            visible={visible === 'confirm'}
            toggle={() => setVisible(visible === 'confirm' ? null : 'confirm')}
            hint={matched ? text('Hai mật khẩu khớp nhau', 'Passwords match') : undefined}
            valid={matched}
          />
        )}
        <Action
          testID="auth-submit"
          label={
            auth.busy
              ? register
                ? text('Đang tạo…', 'Creating…')
                : reset
                  ? text('Đang gửi…', 'Sending…')
                  : text('Đang đăng nhập…', 'Signing in…')
              : reset
                ? text('Gửi liên kết đặt lại', 'Send reset link')
                : title
          }
          icon={register ? UserPlus : reset ? Mail : ArrowRight}
          busy={auth.busy}
          onPress={() => void submit()}
        />
      </View>
      {mode === 'login' && (
        <Action
          testID="auth-create"
          icon={UserPlus}
          label={create}
          tone="plain"
          disabled={auth.busy}
          onPress={() => switchMode('register')}
        />
      )}
    </AccessFrame>
  );
}

const styles = StyleSheet.create({
  forgot: {
    minWidth: 48,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingHorizontal: 3,
    borderRadius: 10,
    flexShrink: 1,
  },
});
