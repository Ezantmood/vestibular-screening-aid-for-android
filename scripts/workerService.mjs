// The operator supplies credentials on stdin. Never log a request body,
// an upstream error message, a key or a signed upload token.
export async function deployWorker({
  account,
  token,
  app,
  marker,
  namespaceId,
  code,
  key,
  replace,
  version,
  main,
  modules = [],
  assets,
}) {
  if (!/^[a-f0-9]{32}$/.test(account) || !token)
    throw Error('Cloudflare account and Worker permissions required');
  // Retain the existing server-only secrets for a versioned camera Web update.
  // This also preserves active 30-minute sessions without exposing the session key.
  const retain = app === 'vestibular-clinic-preview' && replace && !code && !key;
  if (!retain && (!/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/.test(code) || !/^[a-f0-9]{64}$/.test(key)))
    throw Error('Invalid access credentials');
  if (!['vestibular-review', 'vestibular-review-stage', 'vestibular-clinic-preview'].includes(app))
    throw Error('Unexpected site');
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/';
  const path = 'scripts/' + app;
  const api = async (endpoint, method = 'GET', body, bearer = token) => {
    const headers = { Authorization: 'Bearer ' + bearer };
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    const response = await fetch(base + endpoint, {
      method,
      body,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
    });
    const result = await response.json().catch(() => null);
    if (
      method === 'GET' &&
      endpoint === path + '/settings' &&
      response.status === 404 &&
      result?.errors?.[0]?.code === 10007
    )
      return null;
    if (!response.ok || !result?.success)
      throw Error(
        'Worker API ' +
          method +
          ' ' +
          endpoint +
          ' status ' +
          response.status +
          ' codes ' +
          JSON.stringify(result?.errors?.map((e) => e.code) ?? []),
      );
    return result.result;
  };
  const prior = await api(path + '/settings');
  if (!replace && prior !== null) throw Error('Worker already exists. Refusing to overwrite.');
  if (replace && (!prior?.tags?.includes(marker) || !prior.tags.includes('build-' + replace)))
    throw Error('Previous build mismatch. Check the deployment before replacing.');
  const hasAccessSecrets = (settings) =>
    ['ACCESS_CODE', 'SESSION_KEY'].every((name) =>
      settings?.bindings?.some(
        (binding) => binding.name === name && binding.type === 'secret_text',
      ),
    );
  if (retain && !hasAccessSecrets(prior))
    throw Error('Cannot retain missing camera access secrets.');
  const metadata = {
    main_module: 'worker.mjs',
    compatibility_date: '2026-12-01',
    tags: [marker, 'build-' + version],
    observability: { enabled: false },
    ...(retain ? { keep_bindings: ['secret_text'] } : {}),
    bindings: [
      ...(retain
        ? []
        : [
            { type: 'secret_text', name: 'ACCESS_CODE', text: code },
            { type: 'secret_text', name: 'SESSION_KEY', text: key },
          ]),
      {
        type: 'ratelimit',
        name: 'ACCESS_LIMIT',
        namespace_id: namespaceId,
        simple: { limit: 8, period: 60 },
      },
    ],
  };
  if (assets) {
    const { manifest, files } = assets;
    const session = await api(
      path + '/assets-upload-session',
      'POST',
      JSON.stringify({ manifest }),
    );
    if (!session.jwt || !Array.isArray(session.buckets)) throw Error('Unexpected asset session');
    let completed = session.buckets.length ? null : session.jwt;
    for (const bucket of session.buckets) {
      const form = new FormData();
      for (const id of bucket) {
        const file = files.get(id);
        if (!file) throw Error('Unexpected file hash in upload request');
        form.set(id, new Blob([file.data.toString('base64')], { type: file.mime }), id);
      }
      const upload = await api('assets/upload?base64=true', 'POST', form, session.jwt);
      if (upload?.jwt) completed = upload.jwt;
    }
    if (!completed) throw Error('Missing asset completion token');
    metadata.assets = {
      jwt: completed,
      config: { html_handling: 'none', not_found_handling: 'none', run_worker_first: true },
    };
    metadata.bindings.push({ name: 'ASSETS', type: 'assets' });
  }
  const form = new FormData();
  form.set('metadata', JSON.stringify(metadata));
  form.set('worker.mjs', new Blob([main], { type: 'application/javascript+module' }), 'worker.mjs');
  for (const { data, name } of modules)
    form.set(name, new Blob([data], { type: 'application/octet-stream' }), name);
  await api(path, 'PUT', form);
  const settings = await api(path + '/settings');
  if (
    (retain && !hasAccessSecrets(settings)) ||
    !settings?.tags?.includes('build-' + version) ||
    !settings.tags.includes(marker) ||
    settings.observability?.enabled
  )
    throw Error('Unexpected deployed settings');
  const address = await api(
    path + '/subdomain',
    'POST',
    JSON.stringify({ enabled: true, previews_enabled: false }),
  );
  if (!address.enabled || address.previews_enabled) throw Error('Unexpected workers.dev settings');
  console.log('Published', app, version, 'with preview URLs disabled.');
  return version;
}
export async function credentials(previous) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const [code, key] = input.trim().split(/\s+/);
  return {
    code,
    key,
    account: process.env.CLOUDFLARE_ACCOUNT_ID,
    token: process.env.CLOUDFLARE_API_TOKEN,
    replace: previous,
  };
}
