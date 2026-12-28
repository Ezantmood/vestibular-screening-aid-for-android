import { useEffect, useState, type ReactNode } from 'react';
import { tr } from '../web/ui';
import type { Lang } from '../src/clinic/types';

export const gated = !!document.querySelector('meta[name=private-preview]');
const grantKey = 'vsa-preview-expiry';
const duration = 30 * 60 * 1000;
const closedEvent = 'vsa-preview-end';
const readGrant = () => {
  try {
    const until = Number(sessionStorage.getItem(grantKey));
    return until > Date.now() && until - Date.now() <= duration ? until : 0;
  } catch {
    return 0;
  }
};
function storeGrant(until: number) {
  try {
    if (until) sessionStorage.setItem(grantKey, String(until));
    else sessionStorage.removeItem(grantKey);
  } catch {
    /* Online sessions can still run without a persistent grant. */
  }
}
export function closePreview(message = '') {
  if (!gated) return;
  try {
    // Set a deny-only marker, including when the POST has no network.
    document.cookie = '__Host-preview-closed=1; Path=/; Secure; SameSite=Strict; Max-Age=1800';
  } catch {
    /* The tab and its offline grant still close. */
  }
  window.dispatchEvent(new CustomEvent(closedEvent, { detail: message }));
  void fetch('/logout', {
    method: 'POST',
    referrerPolicy: 'same-origin',
    redirect: 'manual',
    cache: 'no-store',
  }).catch(() => undefined);
}

export function PreviewGate({ children, lock }: { children: ReactNode; lock: () => void }) {
  const [state, setState] = useState<'checking' | 'open' | 'closed'>(gated ? 'checking' : 'open');
  const [notice, setNotice] = useState('');
  const [ending, setEnding] = useState(false);
  const lang: Lang =
    document.documentElement.lang === 'vi' ||
    new URLSearchParams(location.search).get('lang') === 'vi'
      ? 'vi'
      : 'en';
  const tx = tr(lang);
  useEffect(() => {
    if (!gated) return;
    let until = readGrant(),
      done = false,
      checking = false;
    let end = 0,
      warn = 0;
    const channel =
      typeof BroadcastChannel === 'function' ? new BroadcastChannel(closedEvent) : null;
    const stop = (notify: boolean, message = '') => {
      if (done) return;
      done = true;
      if (notify) channel?.postMessage('closed');
      storeGrant(0);
      setState('closed');
      setNotice(message);
      lock();
      // Drop only the static installation. Never clear the chart database.
      if ('serviceWorker' in navigator) {
        const sw = navigator.serviceWorker;
        sw.controller?.postMessage('close-preview');
        void sw
          .getRegistration()
          .then(async (registration) => {
            registration?.waiting?.postMessage('close-preview');
            registration?.active?.postMessage('close-preview');
            await registration?.unregister();
          })
          .catch(() => undefined);
      }
      if ('caches' in window)
        void caches
          .keys()
          .then((ids) =>
            Promise.all(
              ids.filter((id) => id.startsWith('vsa-static-')).map((id) => caches.delete(id)),
            ),
          )
          .catch(() => undefined);
    };
    const exit = (event: Event) => stop(true, (event as CustomEvent<string>).detail);
    const arm = () => {
      if (done) return;
      const left = until - Date.now();
      if (!(left > 0 && left <= duration)) {
        stop(false);
        return;
      }
      setState('open');
      window.clearTimeout(end);
      window.clearTimeout(warn);
      setEnding(left <= 120000);
      if (left > 120000) warn = window.setTimeout(() => setEnding(true), left - 120000);
      end = window.setTimeout(() => stop(false), left);
    };
    const check = async () => {
      if (done || checking || document.hidden) return;
      try {
        if (document.cookie.split(';').some((v) => v.trim() === '__Host-preview-closed=1')) {
          stop(false);
          return;
        }
      } catch {
        /* The server still verifies the session. */
      }
      if (until && Date.now() >= until) {
        stop(false);
        return;
      }
      checking = true;
      const sent = Date.now();
      const abort = new AbortController();
      const timeout = window.setTimeout(() => abort.abort(), 8000);
      try {
        const response = await fetch('/session', { cache: 'no-store', signal: abort.signal });
        if (done) return;
        const seconds = Number(response.headers.get('X-Review-Remaining'));
        if (response.status !== 204 || !(seconds > 0 && seconds <= duration / 1000)) {
          stop(false);
          return;
        }
        const received = sent + seconds * 1000;
        until = until ? Math.min(until, received) : received;
        storeGrant(until);
        arm();
      } catch {
        // Never extend the server deadline when offline.
        arm();
      } finally {
        window.clearTimeout(timeout);
        checking = false;
      }
    };
    if (channel) channel.onmessage = () => stop(false);
    const show = () => void check();
    window.addEventListener(closedEvent, exit);
    document.addEventListener('visibilitychange', show);
    window.addEventListener('online', show);
    window.addEventListener('pageshow', show);
    const heartbeat = window.setInterval(show, 60000);
    void check();
    return () => {
      done = true;
      channel?.close();
      window.clearTimeout(end);
      window.clearTimeout(warn);
      window.clearInterval(heartbeat);
      window.removeEventListener(closedEvent, exit);
      document.removeEventListener('visibilitychange', show);
      window.removeEventListener('online', show);
      window.removeEventListener('pageshow', show);
    };
  }, [lock]);
  if (state === 'checking')
    return (
      <p className="loading" role="status">
        {tx('Checking access…', 'Đang kiểm tra quyền truy cập…')}
      </p>
    );
  if (state === 'closed')
    return (
      <main className="wrap session-closed">
        <section className="sheet stack" data-testid="preview-closed">
          <span className="account-step">Vestibular Screening Aid</span>
          <h1>{tx('Preview closed', 'Đã đóng phiên thử')}</h1>
          {notice && <p role="alert">{notice}</p>}
          <p>
            {tx(
              'Reconnect to open a new session with your access code.',
              'Kết nối mạng để mở phiên mới bằng mã truy cập.',
            )}
          </p>
          <a className="session-reopen" href={lang === 'vi' ? '/?lang=vi' : '/'}>
            {tx('Return to access', 'Trở lại trang nhập mã')}
          </a>
        </section>
      </main>
    );
  return (
    <>
      {ending && (
        <p className="notice preview-expiry" role="status">
          {tx(
            'This preview ends within two minutes. Save any changes before continuing.',
            'Phiên thử còn dưới hai phút. Hãy lưu các thay đổi trước khi tiếp tục.',
          )}
        </p>
      )}
      {children}
    </>
  );
}
