import { deployWorker, credentials } from './workerService.mjs';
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const action = process.argv[2];
  if (!['build', 'stage', 'review'].includes(action)) throw Error('Choose build, stage or review.');
  await buildSite();
  const instance = await reviewWorker();
  console.log('Packed simulation', instance.version, instance.bytes, 'compressed bytes');
  if (action !== 'build') {
    const stage = action === 'stage';
    await deployWorker({
      ...(await credentials(process.env.REVIEW_PREVIOUS_BUILD)),
      app: stage ? 'vestibular-review-stage' : 'vestibular-review',
      marker: 'vestibular-simulation',
      namespaceId: stage ? '3819061' : '3819062',
      version: instance.version,
      main: instance.main,
      modules: instance.files.values(),
    });
  }
}
