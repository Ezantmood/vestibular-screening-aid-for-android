import { build } from 'esbuild';
import { createServer } from 'node:http';
import { appendFile, readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { pathToFileURL } from 'node:url';

export const output = resolve('dist/review');
export const cssFonts = ['400Regular', '600SemiBold', '700Bold'];

export async function buildSite(target = output) {
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const result = await build({
    bundle: true,
    format: 'esm',
    splitting: true,
    platform: 'browser',
    entryPoints: { app: 'web/index.tsx' },
    loader: { '.svg': 'text' },
    target: ['chrome105', 'safari16', 'firefox110'],
    outdir: target,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    metafile: true,
    minify: true,
    legalComments: 'inline',
    chunkNames: 'chunks/[name]-[hash]',
  });
  for (const name of Object.keys(result.metafile.inputs)) {
    if (
      /(?:web-clinic\/|src\/(?:camera|storage|patients)\/|browserCamera|Camera2|firebase|vault\.ts|react-native|NativeViewManager)/i.test(
        name,
      )
    )
      throw Error('Unexpected evaluation dependency ' + name);
  }
  await copyCommon(target);
  await appendFile(target + '/theme.css', await readFile('web/simulation.css'));
  await copyFile('web/index.html', target + '/index.html');
  console.log('Built standalone simulation in ' + target);
}

export async function copyCommon(target) {
  for (const weight of cssFonts)
    await copyFile(
      'node_modules/@expo-google-fonts/be-vietnam-pro/' +
        weight +
        '/BeVietnamPro_' +
        weight +
        '.ttf',
      target + '/' + weight.slice(0, 3) + '.ttf',
    );
  for (const name of ['theme.css', 'symbol.svg'])
    await copyFile('web/' + name, target + '/' + name);
  await copyFile('assets/confirm.wav', target + '/confirm.wav');
  const records = await Promise.all(
    [
      '@expo-google-fonts/be-vietnam-pro/LICENSE_FONT',
      'lucide-react/LICENSE',
      'react/LICENSE',
      'react-dom/LICENSE',
      'pdf-lib/LICENSE.md',
      '@pdf-lib/standard-fonts/LICENSE.md',
      '@pdf-lib/upng/LICENSE',
      'scheduler/LICENSE',
      'tslib/LICENSE.txt',
      'pako/LICENSE',
    ].map(async (name) => name + '\n' + (await readFile('node_modules/' + name, 'utf8'))),
  );
  records.push(
    '@pdf-lib/fontkit, an MIT fork by Andrew Dillon of fontkit.\n' +
      (await readFile('web/fontkit-LICENSE.txt', 'utf8')),
  );
  await writeFile(target + '/licences.txt', records.join('\n\n'));
}

export const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};
export async function staticFile(root, url) {
  const path = new URL(url).pathname;
  const file = resolve(root, '.' + (path === '/' ? '/index.html' : path));
  if (!file.startsWith(root + '/')) return new Response(null, { status: 404 });
  try {
    const data = await readFile(file);
    return new Response(data, {
      headers: {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

// The loopback simulation has the same capture restrictions as the hosted reviewer.
export async function simulationFile(root, url) {
  const response = await staticFile(root, url);
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), display-capture=()');
  return response;
}

export async function listen(handler, port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const method = req.method;
      const request = new Request('http://127.0.0.1:' + server.address().port + req.url, {
        method,
        headers: req.headers,
        ...(method === 'GET' || method === 'HEAD' ? {} : { body: req, duplex: 'half' }),
      });
      const answer = await handler(request);
      const headers = Object.fromEntries(answer.headers);
      const set = answer.headers.getSetCookie();
      if (set.length) headers['set-cookie'] = set;
      res.writeHead(answer.status, headers);
      res.end(new Uint8Array(await answer.arrayBuffer()));
    } catch {
      res.writeHead(500);
      res.end('Unavailable');
    }
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildSite();
  if (process.argv.includes('--serve')) {
    const host = await listen(
      (req) => simulationFile(output, req.url),
      Number(process.env.PORT ?? 4173),
    );
    console.log('Local preview ' + host.url);
  }
}
