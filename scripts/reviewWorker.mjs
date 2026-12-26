import { build } from 'esbuild';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { buildSite, mime, output } from './site.mjs';

// Every browser resource is a private data module. There is no assets route
// beside the session handler, including for fonts and dynamic PDF chunks.
export async function reviewWorker() {
  const paths = (await readdir(output, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => resolve(f.parentPath, f.name).slice(output.length).replaceAll('\\', '/'))
    .sort();
  const files = new Map();
  const expected = [
    '/app.js',
    '/index.html',
    '/symbol.svg',
    '/theme.css',
    '/licences.txt',
    '/confirm.wav',
    '/400.ttf',
    '/600.ttf',
    '/700.ttf',
  ];
  if (!expected.every((p) => paths.includes(p))) throw Error('Incomplete simulation');
  const hash = createHash('sha256');
  const modules = [];
  for (const [i, path] of paths.entries()) {
    if (!expected.includes(path) && !/^\/chunks\/[a-zA-Z0-9_-]+\.js$/.test(path))
      throw Error('Unlisted file in simulation');
    const data = await readFile(output + path);
    const item = { data, mime: mime[extname(path)], name: 'asset' + i + '.bin' };
    files.set(path, item);
    modules.push('import f' + i + ' from "./' + item.name + '";');
    hash.update(path).update(data);
  }
  const entries = Array.from(
    files,
    ([path, entry], i) =>
      '[' + JSON.stringify(path) + ',{data:f' + i + ',mime:' + JSON.stringify(entry.mime) + '}]',
  );
  const code = await build({
    entryPoints: ['web-server/handler.mjs'],
    loader: { '.html': 'text', '.svg': 'text' },
    platform: 'browser',
    target: 'es2022',
    bundle: true,
    format: 'esm',
    write: false,
    minifySyntax: true,
  });
  const source = code.outputFiles[0].text;
  const main =
    modules.join('\n') +
    '\n' +
    source +
    '\nconst files=new Map([' +
    entries.join(',') +
    ']);\nexport default {async fetch(request,env){try{return await handle(request,env,files)} catch {return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}})}}};';
  const bytes =
    gzipSync(main).length +
    Array.from(files.values()).reduce((n, item) => n + gzipSync(item.data).length, 0);
  if (bytes > 3 * 1024 * 1024) throw Error('Worker exceeds free size limit');
  const version = hash.update(main).digest('hex').slice(0, 16);
  return { files, main, source, bytes, version };
}

export async function deploy({ account, token, stage, code, key, replace, instance }) {
  const app = 'vestibular-review' + (stage ? '-stage' : '');
  const marker = 'vestibular-simulation';
  if (!/^[a-f0-9]{32}$/.test(account) || !token)
    throw Error('Cloudflare account and Worker permissions required');
  if (!/^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}$/.test(code) || !/^[a-f0-9]{64}$/.test(key))
    throw Error('Invalid review credentials');
  const base =
    'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/' + app;
  const api = async (path, method = 'GET', body, headers = {}) => {
    const response = await fetch(base + path, {
      method,
      body,
      headers: { ...headers, Authorization: 'Bearer ' + token },
    });
    const result = await response.json();
    if (
      method === 'GET' &&
      path === '/settings' &&
      response.status === 404 &&
      result.errors?.[0]?.code === 10007
    )
      return null;
    if (!response.ok || !result.success) {
      const reasons = result.errors?.map((e) => [
        e.code,
        String(e.message)
          .replaceAll(code, '[redacted]')
          .replaceAll(key, '[redacted]')
          .slice(0, 320),
      ]);
      throw Error(
        'Cloudflare ' + method + ' ' + path + ' ' + response.status + ' ' + JSON.stringify(reasons),
      );
    }
    return result.result;
  };
  const prior = await api('/settings');
  if (!replace && prior !== null) throw Error('Worker already exists. Refusing to overwrite.');
  if (replace && (!prior?.tags?.includes(marker) || !prior.tags.includes('build-' + replace)))
    throw Error('Previous version did not match. Check the deployment before replacing.');
  const { version, main, bytes, files } = instance;
  const form = new FormData();
  const metadata = {
    main_module: 'worker.mjs',
    compatibility_date: '2026-12-01',
    tags: [marker, 'build-' + version],
    observability: { enabled: false },
    bindings: [
      { type: 'secret_text', name: 'ACCESS_CODE', text: code },
      { type: 'secret_text', name: 'SESSION_KEY', text: key },
      {
        type: 'ratelimit',
        name: 'ACCESS_LIMIT',
        namespace_id: stage ? '3819061' : '3819062',
        simple: { limit: 8, period: 60 },
      },
    ],
  };
  form.set('metadata', JSON.stringify(metadata));
  form.set('worker.mjs', new Blob([main], { type: 'application/javascript+module' }), 'worker.mjs');
  for (const { data, name } of files.values())
    form.set(name, new Blob([data], { type: 'application/octet-stream' }), name);
  await api('', 'PUT', form);
  const address = await api(
    '/subdomain',
    'POST',
    JSON.stringify({ enabled: true, previews_enabled: false }),
    { 'Content-Type': 'application/json' },
  );
  if (!address.enabled || address.previews_enabled) throw Error('Unexpected workers.dev settings');
  console.log('Published', app, version, bytes, 'compressed bytes. Preview URLs disabled.');
  return version;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const action = process.argv[2];
  if (!['build', 'stage', 'review'].includes(action)) throw Error('Choose build, stage or review.');
  await buildSite();
  const instance = await reviewWorker();
  console.log('Packed simulation', instance.version, instance.bytes, 'compressed bytes');
  if (action !== 'build') {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const [code, key] = input.trim().split(/\s+/);
    await deploy({
      account: process.env.CLOUDFLARE_ACCOUNT_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
      stage: action === 'stage',
      code,
      key,
      replace: process.env.REVIEW_PREVIOUS_BUILD,
      instance,
    });
  }
}
