import { useEffect, useSyncExternalStore } from 'react';
import { tr } from '../web/ui';
import type { Lang } from '../src/clinic/types';

type Status = 'loading' | 'ready' | 'missing' | 'upgrade' | 'unsupported';
const version = document.querySelector<HTMLMetaElement>('meta[name=clinic-build]')?.content;
const count = Number(document.querySelector<HTMLMetaElement>('meta[name=file-count]')?.content);
const available = 'caches' in window && 'serviceWorker' in navigator && !!version && count > 0;
let state: Status = available ? 'loading' : 'unsupported';
const subscribers = new Set<() => void>();
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
function update(next: Status) {
  state = next;
  subscribers.forEach((fn) => fn());
}
let current = 0;
async function present() {
  if (!available || !navigator.serviceWorker.controller) return false;
  const key = 'vsa-static-' + version;
  if (!(await caches.has(key))) return false;
  const all = await (await caches.open(key)).keys();
  return all.length === count && all.every((r) => new URL(r.url).origin === location.origin);
}
export async function registerAssets() {
  if (!available) return;
  const job = ++current;
  const set = (step: Status) => {
    if (job === current) update(step);
  };
  set('loading');
  let timer = 0;
  try {
    const worker = navigator.serviceWorker;
    if (await present()) set('ready');
    const reg = await worker.register('/offline.js', { scope: '/', updateViaCache: 'none' });
    if (reg.waiting) {
      set('upgrade');
      return;
    }
    if (reg.installing || !worker.controller) {
      const installing = reg.installing;
      await Promise.race([
        worker.ready,
        new Promise<void>((resolve, reject) => {
          timer = window.setTimeout(() => reject(Error('Installation timeout')), 90000);
          const check = () => {
            if (installing?.state === 'redundant') reject(Error('Incomplete installation'));
            else if (installing?.state === 'activated') resolve();
          };
          installing?.addEventListener('statechange', check);
          check();
        }),
      ]);
    }
    if (reg.waiting) set('upgrade');
    else set((await present()) ? 'ready' : 'missing');
  } catch {
    set((await present().catch(() => false)) ? 'ready' : 'missing');
  } finally {
    window.clearTimeout(timer);
  }
}
export function OfflineFiles({ lang }: { lang: Lang }) {
  const status = useSyncExternalStore(subscribe, () => state);
  const tx = tr(lang);
  useEffect(() => {
    if (!available) return;
    let active = true;
    async function check() {
      const result = await present().catch(() => false);
      if (active && state !== 'upgrade' && (state !== 'loading' || result))
        update(result ? 'ready' : 'missing');
    }
    void check();
    navigator.serviceWorker.addEventListener('controllerchange', check);
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', check);
    };
  }, []);
  const message = {
    ready: tx(
      'Offline files ready for this session. Sign-in and time limits still apply.',
      'Tệp ngoại tuyến đã sẵn sàng trong phiên này. Vẫn áp dụng đăng nhập và thời hạn phiên.',
    ),
    loading: tx(
      'Preparing offline files. Stay connected.',
      'Đang chuẩn bị tệp ngoại tuyến. Hãy giữ kết nối mạng.',
    ),
    missing: tx(
      'Offline files incomplete. Stay online or retry.',
      'Tệp ngoại tuyến chưa đủ. Hãy giữ kết nối mạng hoặc thử lại.',
    ),
    upgrade: tx(
      'An update is waiting. Save your work and reopen all preview tabs while online.',
      'Có bản cập nhật. Lưu công việc, đóng các tab thử nghiệm và mở lại khi có mạng.',
    ),
    unsupported: tx(
      'This browser needs a connection to open the workspace.',
      'Trình duyệt này cần kết nối mạng để mở ứng dụng.',
    ),
  }[status];
  return (
    <div className="offline-files">
      <small role="status" data-testid="offline-status">
        {message}
      </small>
      {status === 'missing' && (
        <button
          className="plain"
          type="button"
          data-testid="retry-offline"
          onClick={() => void registerAssets()}
        >
          {tx('Retry download', 'Thử tải lại')}
        </button>
      )}
      {version && (
        <small>
          {tx('Web build', 'Bản web')} {version}
        </small>
      )}
    </div>
  );
}
