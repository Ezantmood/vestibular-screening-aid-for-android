import { useEffect, useSyncExternalStore } from 'react';
import { tr } from '../web/ui';
import type { Lang } from '../src/clinic/types';

type Status = 'loading' | 'ready' | 'missing' | 'upgrade' | 'unsupported';
const version = document.querySelector<HTMLMetaElement>('meta[name=clinic-build]')?.content;
const count = Number(document.querySelector<HTMLMetaElement>('meta[name=file-count]')?.content);
export const hosted = !!document.querySelector('meta[name=hosted-clinic]');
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
async function storedStatus(): Promise<Status> {
  if (!available) return 'unsupported';
  const worker = navigator.serviceWorker;
  if (!worker.controller) return 'missing';
  // While an update is waiting, the old offline manifest still controls
  // this tab and cannot serve a new camera worker such as prepare.js.
  // A status read can be interrupted when control changes. Repeat only
  // this read once and still require the controller and full cached set.
  const registration = await worker.getRegistration().catch(() => worker.getRegistration());
  if (!registration || !registration.active || registration.active !== worker.controller)
    return 'missing';
  if (registration.waiting) return 'upgrade';
  if (registration.installing) return 'loading';
  const key = 'vsa-static-' + version;
  if (!(await caches.has(key))) return 'missing';
  const all = await (await caches.open(key)).keys();
  return all.length === count && all.every((r) => new URL(r.url).origin === location.origin)
    ? 'ready'
    : 'missing';
}
// End a hosted session without touching the encrypted chart database.
export async function clearOfflineAssets() {
  ++current;
  update(available ? 'missing' : 'unsupported');
  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.unregister())
      .catch(() => undefined);
  }
  if ('caches' in window) {
    await caches
      .keys()
      .then((ids) =>
        Promise.all(
          ids.filter((id) => id.startsWith('vsa-static-')).map((id) => caches.delete(id)),
        ),
      )
      .catch(() => undefined);
  }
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
    // A transient status lookup failure must not prevent registration.
    // Only the verified manifest and active controller can establish readiness.
    const previous = worker.controller;
    const cached = await storedStatus().catch(() => 'missing' as const);
    if (job !== current) return;
    if (cached === 'ready' || cached === 'upgrade') set(cached);
    const reg = await worker.register('/offline.js', { scope: '/', updateViaCache: 'none' });
    // register() can return the old registration before the browser's
    // background update check starts. A new online build with no matching
    // cached set must explicitly check for the replacement first.
    if (
      cached === 'missing' &&
      navigator.onLine &&
      previous &&
      reg.active &&
      !reg.waiting &&
      !reg.installing
    )
      await reg.update();
    if (reg.waiting) {
      set('upgrade');
      return;
    }
    const installing = reg.installing;
    const replacing = !!reg.active && !!installing;
    if (installing || !worker.controller) {
      await Promise.race([
        // ready already resolves to the previous worker during an upgrade.
        // Wait for the replacement itself without forcing open tabs to switch.
        ...(replacing ? [] : [worker.ready]),
        new Promise<void>((resolve, reject) => {
          timer = window.setTimeout(() => reject(Error('Installation timeout')), 90000);
          const check = () => {
            if (installing?.state === 'redundant') reject(Error('Incomplete installation'));
            else if (
              installing?.state === 'activated' ||
              (replacing && installing?.state === 'installed')
            )
              resolve();
          };
          installing?.addEventListener('statechange', check);
          check();
        }),
      ]);
    }
    if (reg.waiting || (replacing && installing?.state === 'installed')) set('upgrade');
    else set(await storedStatus());
  } catch {
    const cached = await storedStatus().catch(() => 'missing' as const);
    set(cached === 'loading' ? 'missing' : cached);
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
      const job = current;
      const result = await storedStatus().catch(() => 'missing' as const);
      if (
        active &&
        job === current &&
        state !== 'upgrade' &&
        (state !== 'loading' || result === 'ready' || result === 'upgrade')
      )
        update(result);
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
