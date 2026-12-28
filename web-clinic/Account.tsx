import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  Fingerprint,
  Languages,
  LockKeyhole,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  reload,
  type Auth,
} from 'firebase/auth';
import { normalizeEmail, emailError, passwordError } from '../src/auth/policy';
import type { Lang } from '../src/clinic/types';
import { Mark, tr } from '../web/ui';
import { gated, closePreview } from './PreviewGate';
import { messageFor } from './strings';
import { identity, setAccountLanguage } from './services';
import type { Identity } from './records';

export function AccessFrame({
  lang,
  change,
  children,
  photo = false,
}: {
  lang: Lang;
  change?: (v: Lang) => void;
  children: ReactNode;
  photo?: boolean;
}) {
  const tx = tr(lang);
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <main className="sign-in wrap">
      <div className="line">
        <Mark lang={lang} />
        {change && (
          <button
            className="plain"
            data-testid="auth-lang"
            onClick={() => change(lang === 'en' ? 'vi' : 'en')}
          >
            <Languages />
            {tx('Tiếng Việt', 'English')}
          </button>
        )}
      </div>
      <section className="account-shell">
        <div className="account-intro">
          {photo && !imageFailed && (
            <img
              className="account-photo"
              src="/eye.jpg"
              alt=""
              width="1440"
              height="960"
              onError={() => setImageFailed(true)}
            />
          )}
          <div>
            <span className="overline">
              <ShieldCheck />
              {tx('Research preview', 'Bản thử nghiệm')}
            </span>
            <h2>{tx('Clinician workspace', 'Không gian chuyên viên')}</h2>
            <p>
              {tx(
                'Use test accounts and fictional records only. Records stay in this browser.',
                'Chỉ dùng tài khoản thử và hồ sơ giả lập. Hồ sơ lưu tại trình duyệt này.',
              )}
            </p>
          </div>
        </div>
        <div className="account-card stack">{children}</div>
      </section>
      {gated && change && (
        <button
          type="button"
          className="plain exit-preview"
          data-testid="exit-preview"
          onClick={() => closePreview()}
        >
          {tx('Close technical preview', 'Đóng bản thử kỹ thuật')}
        </button>
      )}
      <p className="footnote">
        {tx(
          'For testing workflows only. Do not use for clinical decisions.',
          'Chỉ dùng để thử quy trình. Không dùng cho quyết định y tế.',
        )}
      </p>
    </main>
  );
}

type Page = 'login' | 'register' | 'reset' | 'verify';

export function Account({
  auth,
  lang,
  change,
  complete,
  notice,
}: {
  auth: Auth | null;
  lang: Lang;
  change: (v: Lang) => void;
  complete: (who: Identity) => void;
  notice: string;
}) {
  const tx = tr(lang);
  const [page, setPage] = useState<Page>(
    auth?.currentUser && !auth.currentUser.emailVerified ? 'verify' : 'login',
  );
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  type Field = 'email' | 'password' | 'confirm';
  const [invalid, setInvalid] = useState<Field | null>(null);
  const [error, setError] = useState('');
  const propsFor = (field: Field) => ({
    name: field,
    'aria-describedby': invalid === field ? 'account-field-error' : undefined,
    'aria-invalid': invalid === field || undefined,
    onInput: () => {
      if (invalid === field) setInvalid(null);
    },
  });
  const hint = (field: Field) =>
    invalid === field && (
      <span role="alert" className="field-error" id="account-field-error">
        {field === 'email'
          ? tx('Enter a valid email address.', 'Nhập địa chỉ email hợp lệ.')
          : field === 'confirm'
            ? tx('The passwords differ.', 'Mật khẩu nhập lại chưa khớp.')
            : !password
              ? tx('Enter your password.', 'Nhập mật khẩu.')
              : tx(
                  'Use at least eight characters, a letter and a number.',
                  'Dùng ít nhất tám ký tự gồm chữ và số.',
                )}
      </span>
    );
  const [message, setMessage] = useState(notice);
  const register = page === 'register',
    verify = page === 'verify',
    reset = page === 'reset';
  const heading = {
    login: tx('Sign in', 'Đăng nhập'),
    register: tx('Create an account', 'Tạo tài khoản'),
    reset: tx('Reset password', 'Đặt lại mật khẩu'),
    verify: tx('Verify your email', 'Xác minh email'),
  };
  useEffect(() => {
    if (auth) setAccountLanguage(auth, lang);
  }, [auth, lang]);
  function go(next: Page) {
    setPage(next);
    setInvalid(null);
    setPassword('');
    setConfirm('');
    setMessage('');
    setError('');
  }
  async function action(run: () => Promise<void>) {
    if (busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await run();
    } catch (e) {
      setError(messageFor(lang, e));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || busy) return;
    const address = normalizeEmail(email);
    if (!verify) {
      const field = emailError(address)
        ? 'email'
        : !reset && (!password || (register && passwordError(password)))
          ? 'password'
          : register && password !== confirm
            ? 'confirm'
            : null;
      setInvalid(field);
      if (field) {
        setError('');
        event.currentTarget.querySelector<HTMLInputElement>('[name="' + field + '"]')?.focus();
        return;
      }
    }
    void action(async () => {
      if (verify) {
        const user = auth.currentUser;
        if (!user) {
          go('login');
          return;
        }
        await reload(user);
        if (!user.emailVerified) {
          setError(
            tx(
              'Open the verification link in your inbox first.',
              'Mở liên kết xác minh trong hộp thư trước.',
            ),
          );
          return;
        }
        await user.getIdToken(true);
        complete(identity(user));
        return;
      }
      if (reset) {
        try {
          await sendPasswordResetEmail(auth, address);
        } catch (e) {
          if (!(typeof e === 'object' && e && 'code' in e && e.code === 'auth/user-not-found'))
            throw e;
        }
        go('login');
        setMessage(
          tx(
            'If this email is registered, check your inbox for reset instructions.',
            'Nếu email đã đăng ký, kiểm tra hướng dẫn đặt lại trong hộp thư.',
          ),
        );
        return;
      }
      const { user } = register
        ? await createUserWithEmailAndPassword(auth, address, password)
        : await signInWithEmailAndPassword(auth, address, password);
      setPassword('');
      setConfirm('');
      if (!user.emailVerified) {
        go('verify');
        if (register) await sendEmailVerification(user);
        return;
      }
      complete(identity(user));
    });
  }
  return (
    <AccessFrame lang={lang} change={change} photo={page === 'login'}>
      {gated && (
        <span className="account-step">
          {tx('Step 2 of 2 · Verified account', 'Bước 2/2 · Tài khoản đã xác minh')}
        </span>
      )}
      <h1>{heading[page]}</h1>
      {!auth ? (
        <p role="alert">
          {tx(
            'Account services are unavailable. Rebuild with the verified project configuration.',
            'Chưa có dịch vụ tài khoản. Cần dựng lại với cấu hình dự án đã xác minh.',
          )}
        </p>
      ) : (
        <>
          {verify && (
            <>
              <MailCheck className="modal-glyph" />
              <p>
                {tx('Open the link sent to', 'Mở liên kết đã gửi tới')}{' '}
                <strong>{auth.currentUser?.email}</strong>.{' '}
                {tx('Return here after verification.', 'Quay lại đây sau khi xác minh.')}
              </p>
            </>
          )}
          {reset && (
            <p>
              {tx(
                'Request an email with a password reset link.',
                'Nhận liên kết đặt lại mật khẩu qua email.',
              )}
            </p>
          )}
          <form className="stack" onSubmit={submit} method="post" noValidate>
            {!verify && (
              <label>
                Email
                <input
                  type="email"
                  autoCapitalize="none"
                  autoComplete="username"
                  data-testid="email"
                  {...propsFor('email')}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                {hint('email')}
              </label>
            )}
            {!verify && !reset && (
              <label>
                {tx('Password', 'Mật khẩu')}
                <input
                  type="password"
                  required
                  data-testid="password"
                  {...propsFor('password')}
                  value={password}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {hint('password')}
                {register && (
                  <small>
                    {tx(
                      'At least eight characters including a letter and number.',
                      'Từ tám ký tự, gồm chữ và số.',
                    )}
                  </small>
                )}
              </label>
            )}
            {register && (
              <label>
                {tx('Repeat password', 'Nhập lại mật khẩu')}
                <input
                  type="password"
                  required
                  data-testid="confirm"
                  {...propsFor('confirm')}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
                {hint('confirm')}
              </label>
            )}
            {error && (
              <p className="problem" role="alert">
                {error}
              </p>
            )}
            {message && <p role="status">{message}</p>}
            <button data-testid="authenticate" type="submit" disabled={busy}>
              {busy
                ? tx('Please wait…', 'Đang xử lý…')
                : verify
                  ? tx('I verified my email', 'Tôi đã xác minh')
                  : reset
                    ? tx('Send reset link', 'Gửi liên kết')
                    : heading[page]}{' '}
              <ArrowRight />
            </button>
          </form>
          {verify && (
            <button
              className="secondary"
              disabled={busy}
              data-testid="resend"
              onClick={() =>
                void action(async () => {
                  if (auth.currentUser) {
                    await sendEmailVerification(auth.currentUser);
                    setMessage(tx('Check your inbox.', 'Kiểm tra hộp thư.'));
                  }
                })
              }
            >
              {tx('Resend email', 'Gửi lại email')}
            </button>
          )}
          <div className="line">
            {page === 'login' ? (
              <>
                <button
                  className="plain"
                  data-testid="forgot"
                  disabled={busy}
                  onClick={() => go('reset')}
                >
                  {tx('Forgot password?', 'Quên mật khẩu?')}
                </button>
                <button
                  className="plain"
                  data-testid="register"
                  disabled={busy}
                  onClick={() => go('register')}
                >
                  {heading.register}
                </button>
              </>
            ) : (
              <button
                className="plain"
                data-testid="back-login"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    if (auth.currentUser) await signOut(auth);
                    go('login');
                  })
                }
              >
                {tx('Back to sign in', 'Về đăng nhập')}
              </button>
            )}
          </div>
        </>
      )}
    </AccessFrame>
  );
}

export function LocalLock({
  lang,
  unlock,
  exit,
}: {
  lang: Lang;
  unlock: () => Promise<boolean>;
  exit: () => void;
}) {
  const tx = tr(lang);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <AccessFrame lang={lang}>
      <LockKeyhole className="modal-glyph" />
      <h1>{tx('Workspace locked', 'Đã khóa phiên')}</h1>
      <p>{tx('Use your device to reopen this session.', 'Dùng thiết bị để mở lại phiên này.')}</p>
      {failed && (
        <p role="alert">
          {tx(
            'Could not verify. Retry or sign in again.',
            'Chưa xác minh được. Thử lại hoặc đăng nhập lại.',
          )}
        </p>
      )}
      <button
        disabled={busy}
        data-testid="unlock"
        onClick={async () => {
          setBusy(true);
          try {
            setFailed(!(await unlock()));
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Fingerprint />
        {tx('Unlock', 'Mở khóa')}
      </button>
      <button className="secondary" onClick={exit}>
        {tx('Sign out', 'Đăng xuất')}
      </button>
    </AccessFrame>
  );
}
