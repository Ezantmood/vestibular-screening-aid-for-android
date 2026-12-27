import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { appendFile, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const source =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const digest = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';
const library = 'node_modules/@mediapipe/tasks-vision/';
const local = 'artifacts/models/face_landmarker.task';

async function loadVerifiedModel() {
  let bytes;
  try {
    bytes = await readFile(local);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw Error('Model download failed: ' + response.status);
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Unexpected Face Landmarker bundle. Check the pinned release.');
  return bytes;
}

// Fetch and verify weights at build time only. The camera worker runs offline.
export async function visionAssets(target) {
  const bytes = await loadVerifiedModel();
  await mkdir('artifacts/models', { recursive: true });
  try {
    await writeFile(local, bytes, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const dir = target + '/vision/';
  await mkdir(dir, { recursive: true });
  await writeFile(dir + 'face_landmarker.task', bytes);
  for (const path of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'])
    await copyFile(library + 'wasm/' + path, dir + path);
  for (const path of ['LICENSE', 'NOTICE']) await copyFile(library + path, dir + path + '.txt');
  await appendFile(
    target + '/licences.txt',
    '\n\nGoogle MediaPipe Tasks Vision and Face Landmarker (float16/1)\n' +
      source +
      '\nSHA-256 ' +
      digest +
      '\nApache 2.0. See /vision/LICENSE.txt and /vision/NOTICE.txt.\n',
  );
  await build({
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['chrome105', 'safari16', 'firefox110'],
    entryPoints: {
      worker: 'web-clinic/capture/vision.worker.ts',
      prepare: 'web-clinic/capture/prepare.worker.ts',
      track: 'web-clinic/capture/track.worker.ts',
    },
    outdir: dir,
    minify: true,
    legalComments: 'inline',
  });
}
