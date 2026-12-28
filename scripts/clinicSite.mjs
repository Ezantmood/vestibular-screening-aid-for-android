import { visionAssets } from './visionAssets.mjs';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { appendFile, copyFile, readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { listen, copyCommon, staticFile } from './site.mjs';
import { clinicHeaders } from '../web-server/clinicHeaders.mjs';

export const clinicOutput = resolve('dist/clinic');
export { clinicHeaders };
const keys = [
  'API_KEY',
  'AUTH_DOMAIN',
  'PROJECT_ID',
  'APP_ID',
  'MESSAGING_SENDER_ID',
  'STORAGE_BUCKET',
];
async function publicConfig() {
  let local = {};
  try {
    local = parseEnv(await readFile('.env.local', 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return Object.fromEntries(
    keys.map((k) => {
      const key = 'EXPO_PUBLIC_FIREBASE_' + k;
      return [key, process.env[key] ?? local[key] ?? ''];
    }),
  );
}
export async function buildClinic(target = clinicOutput, config = undefined, gated = false) {
  const values = config ?? (await publicConfig());
  if (gated && !config && keys.some((k) => !values['EXPO_PUBLIC_FIREBASE_' + k]?.trim()))
    throw Error('Complete public Firebase configuration required.');
  if (config && target === clinicOutput)
    throw Error('Test builds require a separate output directory.');
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const define = { 'process.env.NODE_ENV': '"production"' };
  for (const k of keys) {
    const key = 'EXPO_PUBLIC_FIREBASE_' + k;
    define['process.env.' + key] = JSON.stringify(values[key] ?? '');
  }
  const compiled = await build({
    bundle: true,
    format: 'esm',
    platform: 'browser',
    splitting: true,
    target: ['chrome105', 'safari16', 'firefox110'],
    entryPoints: { app: 'web-clinic/index.tsx' },
    loader: { '.svg': 'text' },
    outdir: target,
    jsx: 'automatic',
    metafile: true,
    minify: true,
    legalComments: 'inline',
    define,
    chunkNames: 'chunks/[name]-[hash]',
  });
  for (const entry of Object.keys(compiled.metafile.inputs))
    if (
      /(?:NativeViewManager|react-native\/|camera2\/|src\/clinic\/vault\.ts|web\/index.tsx|SampleReport|src\/clinic\/(?:simulation|sampleBackup)\.ts)/i.test(
        entry,
      )
    )
      throw Error('Unintended browser dependency ' + entry);
  await copyCommon(target);
  for (const path of ['index.html', 'clinic.css', 'eye.jpg'])
    await copyFile('web-clinic/' + path, target + '/' + path);
  if (gated) {
    const file = target + '/index.html';
    const site = await readFile(file, 'utf8');
    if (!site.includes('<head>')) throw Error('Preview marker missing');
    await writeFile(
      file,
      site.replace('<head>', '<head><meta name="private-preview" content="1">'),
    );
  }
  await appendFile(
    target + '/licences.txt',
    '\n\n' +
      (await readFile('web-clinic/eye-CREDIT.txt', 'utf8')) +
      '\nFirebase Web SDK\n' +
      (await readFile('web-clinic/firebase-LICENSE.txt', 'utf8')) +
      '\n\nidb\n' +
      (await readFile('node_modules/idb/LICENSE', 'utf8')),
  );
  await visionAssets(target);
  const files = (await readdir(target, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => resolve(f.parentPath, f.name).slice(target.length).replaceAll('\\', '/'))
    .sort();
  const hash = createHash('sha256');
  const digests = {};
  for (const path of files) {
    const data = await readFile(target + path);
    hash.update(path).update(data);
    digests[path] = 'sha256-' + createHash('sha256').update(data).digest('base64');
  }
  const handler = await readFile('web-clinic/offline.js', 'utf8');
  const version = hash.update(handler).digest('hex').slice(0, 16);
  const index = (await readFile(target + '/index.html', 'utf8')).replace(
    '<head>',
    '<head><meta name="clinic-build" content="' +
      version +
      '"><meta name="file-count" content="' +
      files.length +
      '">',
  );
  await writeFile(target + '/index.html', index);
  digests['/index.html'] = 'sha256-' + createHash('sha256').update(index).digest('base64');
  const worker = handler
    .replace("'BUILD_ID'", JSON.stringify(version))
    .replace("'GATED'", JSON.stringify(gated))
    .replace("'STATIC_PATHS'", JSON.stringify(digests));
  if (!worker.includes(JSON.stringify(version)) || !worker.includes('"/index.html"'))
    throw Error('Offline manifest missing');
  await writeFile(target + '/offline.js', worker);
  console.log('Clinician preview', version, files.length, 'static files.');
  return { files, version };
}
export async function serveClinic(root = clinicOutput, port = 0, isolated = false) {
  const host = await listen(async (req) => {
    if (!['GET', 'HEAD'].includes(req.method)) return new Response(null, { status: 405 });
    const res = await staticFile(root, req.url);
    for (const [k, v] of Object.entries(clinicHeaders)) res.headers.set(k, v);
    if (isolated)
      res.headers.set(
        'Content-Security-Policy',
        clinicHeaders['Content-Security-Policy'].replace(/connect-src [^;]+/, "connect-src 'self'"),
      );
    return res;
  }, port);
  // Platform authenticators require a domain as their relying party.
  return { ...host, url: host.url.replace('127.0.0.1', 'localhost') };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildClinic();
  if (process.argv.includes('--serve')) {
    const host = await serveClinic(clinicOutput, Number(process.env.PORT ?? 4174));
    console.log('Local clinician preview ' + host.url);
  }
}
