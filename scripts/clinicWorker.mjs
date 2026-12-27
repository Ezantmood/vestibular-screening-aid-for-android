import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { buildClinic, clinicOutput } from './clinicSite.mjs';
import { mime } from './site.mjs';
import { deployWorker, credentials } from './workerService.mjs';

const required = [
  '/app.js',
  '/index.html',
  '/offline.js',
  '/theme.css',
  '/clinic.css',
  '/eye.jpg',
  '/symbol.svg',
  '/confirm.wav',
  '/licences.txt',
  '/400.ttf',
  '/600.ttf',
  '/700.ttf',
  '/vision/worker.js',
  '/vision/prepare.js',
  '/vision/track.js',
  '/vision/face_landmarker.task',
  '/vision/vision_wasm_internal.js',
  '/vision/vision_wasm_internal.wasm',
  '/vision/LICENSE.txt',
  '/vision/NOTICE.txt',
];
export async function clinicWorker(target = clinicOutput, config) {
  const pack = await buildClinic(target, config, true);
  const paths = [...pack.files, '/offline.js'];
  if (required.some((p) => !paths.includes(p))) throw Error('Incomplete private preview');
  const types = {},
    manifest = {},
    files = new Map();
  let bytes = 0;
  for (const path of paths) {
    if (!required.includes(path) && !/^\/chunks\/[A-Za-z0-9_-]+\.js$/.test(path))
      throw Error('Unlisted clinic asset');
    const data = await readFile(target + path);
    if (!data.length || data.length > 25 * 1024 * 1024) throw Error('Unexpected size for ' + path);
    const type = mime[extname(path)] ?? 'application/octet-stream';
    const id = createHash('sha256').update(data).update(extname(path)).digest('hex').slice(0, 32);
    types[path] = type;
    manifest[path] = { hash: id, size: data.length };
    files.set(id, { mime: type, data });
    bytes += data.length;
  }
  const bundle = await build({
    bundle: true,
    entryPoints: ['web-server/preview.mjs'],
    loader: { '.html': 'text', '.svg': 'text' },
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    write: false,
    minifySyntax: true,
  });
  const source = bundle.outputFiles[0].text;
  const version = createHash('sha256')
    .update(pack.version)
    .update(source)
    .update(JSON.stringify(manifest))
    .digest('hex')
    .slice(0, 16);
  const main =
    source +
    '\nexport default createPreview(' +
    JSON.stringify(version) +
    ',' +
    JSON.stringify(types) +
    ');';
  if (gzipSync(main).length > 3 * 1024 * 1024) throw Error('Worker over free size limit');
  console.log('Packed technical preview', version, paths.length, 'private assets,', bytes, 'bytes');
  return { main, version, assets: { manifest, files }, paths };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const action = process.argv[2];
  if (!['build', 'preview'].includes(action)) throw Error('Choose build or preview');
  const site = await clinicWorker();
  if (action === 'preview') {
    const secret = await credentials(process.env.CLINIC_PREVIOUS_BUILD);
    await deployWorker({
      ...secret,
      ...site,
      app: 'vestibular-clinic-preview',
      marker: 'vestibular-technical-preview',
      namespaceId: '3819063',
    });
  }
}
