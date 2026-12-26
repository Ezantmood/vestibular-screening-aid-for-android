import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { signOut, type Auth } from 'firebase/auth';
import { X } from 'lucide-react';
import { sessionExpired, SESSION_TIMEOUT_MS } from '../src/auth/policy';
import type { Lang } from '../src/clinic/types';
import { isPurged } from '../src/clinic/rules';
import { tr } from '../web/ui';
import { AccessFrame, Account, LocalLock } from './Account';
import { SessionContext } from './context';
import {
  setAccountLanguage,
  openAccount,
  identity,
  dbName,
  clockKey,
  isCurrent,
  playConfirmation,
} from './services';
import { chartCommand } from './storage';
import { ClinicProblem, type Change, type ChartView, type Identity } from './records';
import { messageFor } from './strings';
import { reopen } from './unlock';
import { Workspace } from './Workspace';
import { registerAssets } from './OfflineFiles';
import { closePreview, gated, PreviewGate } from './PreviewGate';

let activeAccount: Auth | null = null;
function lockPreview() {
  try {
    sessionStorage.removeItem(clockKey);
  } catch {
    /* No persistent session to restore. */
  }
  if (activeAccount) void signOut(activeAccount).catch(() => undefined);
}
function activeSince() {
  try {
    return Number(sessionStorage.getItem(clockKey));
  } catch {
    return 0;
  }
}
function current(last: number) {
  const now = Date.now();
  return last > 0 && last <= now && !sessionExpired(last, now);
}
function keepClock() {
  const stamp = Date.now();
  try {
    sessionStorage.setItem(clockKey, String(stamp));
  } catch {
    /* A nonpersistent tab cannot reopen. */
  }
  return stamp;
}
function Root() {
  const [auth] = useState(() => {
    activeAccount = openAccount();
    return activeAccount;
  });
  const [lang, setLang] = useState<Lang>(() =>
    new URLSearchParams(location.search).get('lang') === 'vi' ? 'vi' : 'en',
  );
  const [opening, setOpening] = useState(Boolean(auth));
  const [notice, setNotice] = useState('');
  const [session, setSession] = useState<{ who: Identity; fresh: boolean } | null>(null);
  function signedIn(who: Identity) {
    keepClock();
    setNotice('');
    setSession({ who, fresh: true });
  }
  const exit = useCallback((notice: string) => {
    try {
      sessionStorage.removeItem(clockKey);
    } catch {
      /* Already signed out. */
    }
    setSession(null);
    setNotice(notice);
  }, []);
  useEffect(() => {
    let alive = true;
    async function initialise() {
      if (!auth) return;
      try {
        await auth.authStateReady();
        if (!alive) return;
        if (auth.currentUser?.emailVerified) {
          if (current(activeSince())) setSession({ who: identity(auth.currentUser), fresh: false });
          else await signOut(auth);
        }
      } catch {
        if (alive) setNotice('Unable to restore the session.');
      } finally {
        if (alive) setOpening(false);
      }
    }
    void initialise();
    return () => {
      alive = false;
    };
  }, [auth]);
  useEffect(() => {
    if (gated && session) registerAssets();
  }, [session]);
  useEffect(() => {
    document.documentElement.lang = lang === 'vi' ? 'vi' : 'en-AU';
    document.title =
      lang === 'vi'
        ? 'Vestibular Screening Aid | Bản thử nghiệm'
        : 'Vestibular Screening Aid | Research preview';
  }, [lang]);
  if (opening)
    return (
      <p className="loading" role="status">
        {tr(lang)('Opening…', 'Đang mở…')}
      </p>
    );
  if (!session || !auth)
    return <Account auth={auth} lang={lang} change={setLang} complete={signedIn} notice={notice} />;
  return (
    <SignedIn
      key={session.who.uid}
      {...session}
      auth={auth}
      exit={exit}
      language={lang}
      onLanguage={setLang}
    />
  );
}

function SignedIn({
  who,
  auth,
  fresh,
  exit,
  language,
  onLanguage,
}: {
  who: Identity;
  auth: Auth;
  fresh: boolean;
  exit: (msg: string) => void;
  language: Lang;
  onLanguage: (lang: Lang) => void;
}) {
  const [view, setView] = useState<ChartView | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [iteration, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const lang = view?.settings.language ?? language;
  const tx = tr(lang);
  const [started] = useState(() => activeSince() || Date.now());
  const last = useRef(started);
  const leaving = useRef(false);
  const pending = useRef(false);
  const authorised = useCallback(
    () => isCurrent(auth, who) && current(last.current) && !leaving.current,
    [auth, who],
  );
  const broadcast = useRef<BroadcastChannel | null>(null);
  const initialLanguage = useRef(language);
  const notify = useCallback((message: string, error = false) => setNotice({ message, error }), []);
  const logout = useCallback(
    async (expired = false, wipe = false) => {
      if (leaving.current) return;
      leaving.current = true;
      setClosing(true);
      let warning = '';
      try {
        if (isCurrent(auth, who)) {
          try {
            const updated = await chartCommand(dbName, who, () => isCurrent(auth, who), {
              type: 'logout',
              wipe,
            });
            broadcast.current?.postMessage(updated.revision);
          } catch {
            warning = tr(lang)(
              'Signed out. Unable to confirm the local change.',
              'Đã đăng xuất. Chưa xác nhận được thay đổi tại máy.',
            );
          }
        }
      } finally {
        try {
          await signOut(auth);
        } catch {
          warning = tr(lang)(
            'This tab is locked. Close it before leaving.',
            'Tab đã khóa. Hãy đóng tab trước khi rời đi.',
          );
        }
        const message =
          warning ||
          (expired
            ? tr(lang)('Session expired. Sign in again.', 'Phiên hết hạn. Đăng nhập lại.')
            : '');
        exit(message);
        if (gated) closePreview(message);
      }
    },
    [auth, who, lang, exit],
  );
  useEffect(() => {
    let alive = true;
    async function initialise() {
      setFailure(null);
      try {
        const initial = await chartCommand(dbName, who, authorised, {
          type: 'open',
          lang: initialLanguage.current,
          login: fresh,
        });
        if (!alive || !authorised()) return;
        setLocked(!fresh && Boolean(initial.unlock));
        setView(initial);
        broadcast.current?.postMessage(initial.revision);
      } catch (error) {
        if (alive) setFailure(error);
      }
    }
    void initialise();
    return () => {
      alive = false;
    };
  }, [who, fresh, authorised, iteration]);
  useEffect(() => {
    onLanguage(lang);
    setAccountLanguage(auth, lang);
  }, [auth, lang, onLanguage]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const id = window.setTimeout(() => setNotice(null), 4300);
    return () => window.clearTimeout(id);
  }, [notice]);
  useEffect(() => {
    let timer = 0;
    const expire = () => {
      if (!current(last.current) || !isCurrent(auth, who)) void logout(true);
    };
    const arm = () => {
      clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          expire();
          if (!leaving.current) arm();
        },
        Math.max(1, last.current + SESSION_TIMEOUT_MS - Date.now()),
      );
    };
    const activity = (e: Event) => {
      if (!e.isTrusted || locked || leaving.current) return;
      if (!authorised()) {
        void logout(true);
        return;
      }
      last.current = keepClock();
      arm();
    };
    const visibility = () => {
      expire();
      if (document.hidden && view?.unlock) setLocked(true);
    };
    const confirmPending = (event: BeforeUnloadEvent) => {
      if (!pending.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const pageHide = () => {
      document.documentElement.style.visibility = 'hidden';
    };
    const show = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
      else expire();
    };
    const network = () => setOnline(navigator.onLine);
    const ac = new AbortController();
    const options = { signal: ac.signal };
    for (const event of ['keydown', 'pointerdown', 'touchstart', 'input', 'wheel'])
      window.addEventListener(event, activity, { ...options, capture: true, passive: true });
    document.addEventListener('visibilitychange', visibility, options);
    window.addEventListener('pageshow', show, options);
    window.addEventListener('pagehide', pageHide, options);
    window.addEventListener('beforeunload', confirmPending, options);
    window.addEventListener('online', network, options);
    window.addEventListener('offline', network, options);
    expire();
    arm();
    return () => {
      ac.abort();
      clearTimeout(timer);
    };
  }, [auth, who, authorised, logout, locked, view?.unlock]);
  useEffect(() => {
    if (typeof BroadcastChannel !== 'function') return;
    const channel = new BroadcastChannel(dbName);
    broadcast.current = channel;
    channel.onmessage = () => {
      if (!view || !authorised()) return;
      void chartCommand(dbName, who, authorised, null)
        .then((latest) => {
          if (!authorised() || latest.revision <= view.revision) return;
          if (
            latest.profile.role !== view.profile.role ||
            Boolean(latest.unlock) !== Boolean(view.unlock)
          )
            location.reload();
          else setConflict(true);
        })
        .catch(() => {
          if (authorised()) setConflict(true);
        });
    };
    return () => {
      channel.close();
      broadcast.current = null;
    };
  }, [view, who, authorised]);
  const commit = useCallback(
    async (change: Change, confirm = false) => {
      if (!authorised()) {
        void logout(true);
        return false;
      }
      if (!view || pending.current || locked) return false;
      pending.current = true;
      setBusy(true);
      setNotice(null);
      try {
        const next = await chartCommand(dbName, who, authorised, change, view.revision);
        if (!authorised()) return false;
        setView(next);
        broadcast.current?.postMessage(next.revision);
        if (confirm) {
          if (next.settings.confirmationSound) playConfirmation();
          notify(tr(lang)('Saved on this device.', 'Đã lưu tại máy.'));
        }
        return true;
      } catch (error) {
        if (error instanceof ClinicProblem && error.reason === 'stale') setConflict(true);
        else notify(messageFor(lang, error), true);
        return false;
      } finally {
        pending.current = false;
        setBusy(false);
      }
    },
    [authorised, view, logout, who, notify, lang, locked],
  );
  useEffect(() => {
    if (!view || locked || conflict || closing) return;
    const check = () => {
      if (view.patients.some((p) => isPurged(p, Date.now()))) void commit({ type: 'purge' });
    };
    const timer = window.setInterval(check, 60000);
    return () => window.clearInterval(timer);
  }, [view, commit, locked, conflict, closing]);
  if (closing)
    return (
      <p className="loading" role="status">
        {tx('Signing out…', 'Đang đăng xuất…')}
      </p>
    );
  if (failure)
    return (
      <AccessFrame lang={lang}>
        <h1>{tx('Local records locked', 'Kho hồ sơ đang khóa')}</h1>
        <p role="alert">{messageFor(lang, failure)}</p>
        <button onClick={() => retry((n) => n + 1)}>{tx('Try again', 'Thử lại')}</button>
        <button className="plain" onClick={() => void logout()}>
          {tx('Sign out', 'Đăng xuất')}
        </button>
      </AccessFrame>
    );
  if (!view)
    return (
      <p role="status" className="loading">
        {tx('Opening local records…', 'Đang mở hồ sơ…')}
      </p>
    );
  if (locked && view.unlock)
    return (
      <LocalLock
        lang={lang}
        exit={() => void logout()}
        unlock={async () => {
          if (!view.unlock || !authorised() || !(await reopen(who, view.unlock)) || !authorised())
            return false;
          last.current = keepClock();
          setLocked(false);
          return true;
        }}
      />
    );
  if (conflict)
    return (
      <AccessFrame lang={lang}>
        <h1>{tx('Records changed', 'Hồ sơ đã thay đổi')}</h1>
        <p role="alert">{messageFor(lang, new ClinicProblem('stale'))}</p>
        <button data-testid="reload" onClick={() => location.reload()}>
          {tx('Reload records', 'Tải lại hồ sơ')}
        </button>
        <button className="plain" onClick={() => void logout()}>
          {tx('Sign out', 'Đăng xuất')}
        </button>
      </AccessFrame>
    );
  return (
    <SessionContext.Provider
      value={{
        who,
        view,
        lang,
        busy,
        commit,
        logout: () => logout(false, view.settings.wipeOnLogout),
        lock: () => setLocked(true),
        notify,
      }}
    >
      <Workspace online={online} success={notice && !notice.error ? notice.message : null} />
      {notice?.error && (
        <div
          className={'toast' + (notice.error ? ' problem' : '')}
          role={notice.error ? 'alert' : 'status'}
        >
          <span>{notice.message}</span>
          <button
            className="icon-button"
            aria-label={tx('Close', 'Đóng')}
            onClick={() => setNotice(null)}
          >
            <X />
          </button>
        </div>
      )}
    </SessionContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <PreviewGate lock={lockPreview}>
    <Root />
  </PreviewGate>,
);

if (!gated) registerAssets();
