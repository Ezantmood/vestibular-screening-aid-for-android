// Only the HTTPS review service provides this meta tag. Local previews stay offline.
export function watchReviewSession() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name=review-remaining]');
  if (!meta) return;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('review') : null;
  let timer = 0,
    exiting = false;
  let expires = Date.now() + Number(meta.content) * 1000;
  function leave() {
    if (exiting) return;
    exiting = true;
    document.body.replaceChildren();
    location.replace('/');
  }
  function arm() {
    window.clearTimeout(timer);
    timer = window.setTimeout(leave, Math.max(0, expires - Date.now()));
  }
  async function check() {
    if (Date.now() >= expires) return leave();
    try {
      const response = await fetch('/session', { cache: 'no-store' });
      if (response.status === 401) return leave();
      if (response.status === 204) {
        const remaining = Number(response.headers.get('X-Review-Remaining'));
        if (remaining <= 0 || !Number.isFinite(remaining)) return leave();
        expires = Math.min(expires, Date.now() + remaining * 1000);
        arm();
      }
    } catch {
      // Do not extend the review period while disconnected.
    }
  }
  arm();
  if (channel)
    channel.onmessage = () => {
      document.body.replaceChildren();
      window.setTimeout(leave, 1600);
    };
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) leave();
  });
  window.addEventListener('pagehide', () => {
    document.body.replaceChildren();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void check();
  });
  document.addEventListener('submit', (event) => {
    if (
      event.target instanceof HTMLFormElement &&
      event.target.getAttribute('action') === '/logout'
    ) {
      channel?.postMessage('ended');
    }
  });
  window.setInterval(() => {
    if (!document.hidden) void check();
  }, 60_000);
}
