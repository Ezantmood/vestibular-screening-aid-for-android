import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import type { ReactNode } from 'react';
import * as LocalAuthentication from 'expo-local-authentication';
import {
  decideAuthGate,
  mapAuthError,
  normalizeEmail,
  registerInputError,
  emailError,
  sessionExpired,
  type AuthGate,
} from './policy';
import {
  authErrorCode,
  createFirebaseAuthClient,
  type ClinicianAccount,
  type FirebaseAuthClient,
} from './firebaseClient';
import {
  clearLocalSession,
  loadLocalSession,
  saveLocalSession,
  type LocalSession,
} from './localSession';
import { loadLanguage, registrationSessionError, saveLanguage } from './language';
import type { Lang } from '../clinic/types';
import { audit, updateVault } from '../clinic/vault';
import { firebaseConfigFromBundle } from './runtimeConfig';

const IDLE_CHECK_MS = 1_000;

type AuthContextValue = {
  gate: AuthGate;
  booting: boolean;
  email: string | null;
  uid: string | null;
  startedAtMs: number | null;
  language: Lang;
  changeLanguage: (language: Lang) => void;
  busy: boolean;
  verificationUnsent: boolean;
  error: string | null;
  info: string | null;
  biometricOfferVisible: boolean;
  clearMessages: () => void;
  register: (email: string, password: string, confirm: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: (notice?: string) => Promise<void>;
  sendReset: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshVerification: () => Promise<void>;
  unlockWithBiometric: () => Promise<void>;
  enableBiometric: () => Promise<void>;
  dismissBiometricPrompt: () => Promise<void>;
  markActivity: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function formError(message: string): Error {
  return Object.assign(new Error(message), { code: 'form' });
}

function freshSession(uid: string, previous: LocalSession | null): LocalSession {
  const sameUser = previous?.uid === uid;
  const at = Date.now();
  return {
    uid,
    startedAtMs: at,
    lastActivityMs: at,
    biometricEnabled: sameUser ? previous.biometricEnabled : false,
    biometricPromptDismissed: sameUser ? previous.biometricPromptDismissed : false,
  };
}

function bootFirebase(): {
  client: FirebaseAuthClient | null;
  configured: boolean;
  bootError: string | null;
} {
  const config = firebaseConfigFromBundle();
  if (!config) return { client: null, configured: false, bootError: null };
  try {
    return { client: createFirebaseAuthClient(config), configured: true, bootError: null };
  } catch {
    return { client: null, configured: false, bootError: 'Không mở được Firebase Auth.' };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [boot] = useState(bootFirebase);
  const [language, setLanguage] = useState<Lang>('vi');
  const [languageLoaded, setLanguageLoaded] = useState(false);
  useEffect(() => {
    void loadLanguage()
      .then(setLanguage)
      .catch(() => undefined)
      .finally(() => setLanguageLoaded(true));
  }, []);
  const changeLanguage = useCallback((next: Lang) => {
    setLanguage(next);
    void saveLanguage(next).catch(() => undefined);
  }, []);
  const clientRef = useRef(boot.client);
  useEffect(() => {
    clientRef.current?.setLanguage(language);
  }, [language]);
  const signingOut = useRef(false);
  const accountRevision = useRef(0);
  const lastSavedActivity = useRef(0);
  const [authReady, setAuthReady] = useState(!boot.configured);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [biometricReady, setBiometricReady] = useState(false);
  const [biometricHardware, setBiometricHardware] = useState(false);
  const [account, setAccount] = useState<ClinicianAccount | null>(null);
  const [local, setLocal] = useState<LocalSession | null>(null);
  const [biometricUnlocked, setBiometricUnlocked] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [request, setRequest] = useState<'sign-in' | 'action' | null>(null);
  const busy = request !== null;
  const [verificationUnsent, setVerificationUnsent] = useState(false);
  const [error, setError] = useState<string | null>(boot.bootError);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const client = clientRef.current;
    if (!boot.configured || !client) return;
    return client.watch((next) => {
      accountRevision.current++;
      setAccount(next);
      setAuthReady(true);
    });
  }, [boot.configured]);

  useEffect(() => {
    let cancelled = false;
    loadLocalSession()
      .then((stored) => {
        if (cancelled) return;
        setLocal(stored);
        setNowMs(Date.now());
      })
      .catch(() => {
        if (!cancelled) setLocal(null);
      })
      .finally(() => {
        if (!cancelled) setSessionLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()])
      .then(([hardware, enrolled]) => {
        if (!cancelled) setBiometricHardware(hardware && enrolled);
      })
      .catch(() => {
        if (!cancelled) setBiometricHardware(false);
      })
      .finally(() => {
        if (!cancelled) setBiometricReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = useCallback(
    async (nextNotice?: string) => {
      accountRevision.current++;
      const exiting =
        clientRef.current && account?.emailVerified && local?.uid === account.uid
          ? account.uid
          : null;
      setNotice(nextNotice ?? null);
      setVerificationUnsent(false);
      setError(null);
      setInfo(null);
      setBiometricUnlocked(false);
      setAccount(null);
      setLocal(null);
      await clearLocalSession().catch(() => undefined);
      await clientRef.current?.logout().catch(() => undefined);
      if (exiting) {
        await updateVault((data) =>
          audit(data, {
            at: new Date().toISOString(),
            uid: exiting,
            action: 'logout',
            detail: nextNotice ? 'idle' : 'manual',
          }),
        ).catch(() => undefined);
      }
    },
    [account, local],
  );

  const rememberLogin = useCallback(
    async (next: ClinicianAccount, registered = false) => {
      const session = freshSession(next.uid, local);
      // Keep the gate closed until the local session has been written.
      try {
        await saveLocalSession(session);
      } catch {
        setBiometricUnlocked(false);
        setLocal(null);
        setAccount(null);
        await clearLocalSession().catch(() => undefined);
        await clientRef.current?.logout().catch(() => undefined);
        throw formError(
          registered
            ? registrationSessionError
            : 'Chưa lưu được phiên trên máy. Kiểm tra dung lượng rồi thử lại.',
        );
      }
      setLocal(session);
      setBiometricUnlocked(true);
      setNotice(null);
    },
    [local],
  );

  const run = useCallback(
    async (work: () => Promise<void>, kind: 'sign-in' | 'action' = 'action') => {
      setRequest(kind);
      setError(null);
      setInfo(null);
      try {
        await work();
      } catch (caught) {
        if (authErrorCode(caught) === 'form' && caught instanceof Error) setError(caught.message);
        else setError(mapAuthError(authErrorCode(caught)));
      } finally {
        setRequest(null);
      }
    },
    [],
  );

  const register = useCallback(
    (email: string, password: string, confirm: string) =>
      run(async () => {
        const validation = registerInputError(email, password, confirm);
        if (validation) throw formError(validation);
        const client = clientRef.current;
        if (!client) throw formError('Chưa có cấu hình Firebase.');
        const next = await client.register(normalizeEmail(email), password);
        await rememberLogin(next.account, true);
        setVerificationUnsent(!next.verificationSent);
        if (!next.verificationSent) {
          throw formError('Tài khoản đã tạo, nhưng email xác nhận chưa gửi được. Hãy bấm gửi lại.');
        }
      }, 'sign-in'),
    [rememberLogin, run],
  );

  const login = useCallback(
    (email: string, password: string) =>
      run(async () => {
        const validation = emailError(email) ?? (password ? null : 'Hãy nhập mật khẩu.');
        if (validation) throw formError(validation);
        const client = clientRef.current;
        if (!client) throw formError('Chưa có cấu hình Firebase.');
        const next = await client.login(normalizeEmail(email), password);
        await rememberLogin(next);
        setVerificationUnsent(false);
      }, 'sign-in'),
    [rememberLogin, run],
  );

  const sendReset = useCallback(
    (email: string) =>
      run(async () => {
        const validation = emailError(email);
        if (validation) throw formError(validation);
        const client = clientRef.current;
        if (!client) throw formError('Chưa có cấu hình Firebase.');
        try {
          await client.sendPasswordReset(normalizeEmail(email));
        } catch (caught) {
          if (authErrorCode(caught) !== 'auth/user-not-found') throw caught;
        }
        setInfo('Nếu email đã đăng ký, hãy mở hộp thư để đặt lại mật khẩu.');
      }),
    [run],
  );

  const resendVerification = useCallback(
    () =>
      run(async () => {
        const client = clientRef.current;
        if (!client) return;
        await client.sendVerification();
        setVerificationUnsent(false);
        setInfo('Đã gửi lại email xác nhận.');
      }),
    [run],
  );

  const refreshVerification = useCallback(
    () =>
      run(async () => {
        const client = clientRef.current;
        if (!client) return;
        const next = await client.reloadAccount();
        if (!next?.emailVerified) {
          setError('Email chưa được xác nhận. Hãy mở liên kết trong hộp thư.');
          return;
        }
        setAccount(next);
        setInfo(null);
      }),
    [run],
  );

  // A device prompt can outlive the session that requested it. Never publish
  // a late choice, or show success while its local write can still fail.
  const biometricAction = useCallback(
    (action: 'unlock' | 'enable' | 'later') =>
      run(async () => {
        if (!account?.emailVerified || local?.uid !== account.uid) return;
        const revision = accountRevision.current;
        const unlock = action === 'unlock';
        const en = language === 'en';
        if (action !== 'later') {
          const result = await LocalAuthentication.authenticateAsync({
            promptMessage: unlock
              ? en
                ? 'Quick sign-in'
                : 'Đăng nhập nhanh'
              : en
                ? 'Enable quick sign-in'
                : 'Bật đăng nhập nhanh',
            cancelLabel: en ? 'Cancel' : 'Hủy',
            disableDeviceFallback: true,
          });
          if (revision !== accountRevision.current) return;
          if (!result.success) {
            setError(
              unlock ? 'Chưa mở khóa được bằng sinh trắc học.' : 'Chưa bật đăng nhập nhanh.',
            );
            return;
          }
        }
        const at = Date.now();
        if (sessionExpired(local.lastActivityMs, at)) {
          setNowMs(at);
          return;
        }
        const next = {
          ...local,
          lastActivityMs: at,
          biometricEnabled: action === 'enable' || local.biometricEnabled,
          biometricPromptDismissed: true,
        };
        try {
          await saveLocalSession(next);
        } catch {
          if (revision === accountRevision.current)
            setError('Chưa lưu được lựa chọn. Hãy thử lại.');
          return;
        }
        if (revision !== accountRevision.current) return;
        setLocal(next);
        if (unlock) {
          setBiometricUnlocked(true);
          setNowMs(at);
        }
      }),
    [account, language, local, run],
  );
  const unlockWithBiometric = useCallback(() => biometricAction('unlock'), [biometricAction]);
  const enableBiometric = useCallback(() => biometricAction('enable'), [biometricAction]);
  const dismissBiometricPrompt = useCallback(() => biometricAction('later'), [biometricAction]);

  const markActivity = useCallback(() => {
    if (!account || signingOut.current) return;
    const at = Date.now();
    if (!local || local.uid !== account.uid || at - lastSavedActivity.current < 5_000) return;
    lastSavedActivity.current = at;
    const session = { ...local, lastActivityMs: at };
    setLocal(session);
    void saveLocalSession(session).catch(() => undefined);
  }, [account, local]);

  useEffect(() => {
    if (!account) return;
    const timer = setInterval(() => setNowMs(Date.now()), IDLE_CHECK_MS);
    const kick = setTimeout(() => setNowMs(Date.now()), 0);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNowMs(Date.now());
    });
    return () => {
      clearInterval(timer);
      clearTimeout(kick);
      subscription.remove();
    };
  }, [account]);

  // The account listener may report the same UID as a leftover local session
  // before the new sign-in has completed its own write.
  const sameSession = request !== 'sign-in' && account !== null && local?.uid === account.uid;
  const idleExpired =
    sameSession && local !== null && nowMs > 0 && sessionExpired(local.lastActivityMs, nowMs);

  useEffect(() => {
    if (!idleExpired || signingOut.current) return;
    signingOut.current = true;
    void logout('Phiên đã hết hạn sau 15 phút không sử dụng. Hãy đăng nhập lại.').finally(() => {
      signingOut.current = false;
    });
  }, [idleExpired, logout]);

  const biometric =
    !biometricHardware || !local?.biometricEnabled || local.uid !== account?.uid
      ? 'disabled'
      : biometricUnlocked
        ? 'unlocked'
        : 'locked';

  const gate = decideAuthGate({
    configured: boot.configured,
    account: account && sameSession ? { emailVerified: account.emailVerified } : null,
    idleExpired,
    biometric,
    notice,
  });

  const value = useMemo<AuthContextValue>(
    () => ({
      gate,
      booting: !authReady || !sessionLoaded || !biometricReady || !languageLoaded,
      language,
      changeLanguage,
      startedAtMs: sameSession ? (local.startedAtMs ?? local.lastActivityMs) : null,
      email: account?.email ?? null,
      uid: account?.uid ?? null,
      busy,
      verificationUnsent,
      error,
      info,
      biometricOfferVisible:
        gate.status === 'ready' &&
        biometricHardware &&
        local?.biometricEnabled !== true &&
        local?.biometricPromptDismissed !== true,
      clearMessages: () => {
        setError(null);
        setInfo(null);
      },
      register,
      login,
      logout,
      sendReset,
      resendVerification,
      refreshVerification,
      unlockWithBiometric,
      enableBiometric,
      dismissBiometricPrompt,
      markActivity,
    }),
    [
      account?.email,
      account?.uid,
      authReady,
      language,
      languageLoaded,
      changeLanguage,
      local?.startedAtMs,
      local?.lastActivityMs,
      sameSession,
      biometricHardware,
      biometricReady,
      busy,
      verificationUnsent,
      dismissBiometricPrompt,
      enableBiometric,
      error,
      gate,
      info,
      local?.biometricEnabled,
      local?.biometricPromptDismissed,
      login,
      logout,
      markActivity,
      refreshVerification,
      register,
      resendVerification,
      sendReset,
      sessionLoaded,
      unlockWithBiometric,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
