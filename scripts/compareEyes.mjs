// Voluntary local offline evaluation. Never send images, paths or individual
// annotations to a server. Arguments are paired video and text label files.
// LPW (Tonsen et al., 2016) https://doi.org/10.18419/DARUS-3237, CC BY-NC-SA 4.0.
// Input files are not redistributed. Frame positions are full-frame pixels.
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
const { outputFiles } = await build({
  entryPoints: ['scripts/pupilComparison.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { CentreComparison } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);
const inputs = process.argv.slice(2);
function evaluate(frames) {
  const batch = new CentreComparison();
  for (const frame of frames) batch.add(frame);
  const stats = batch.stats();
  console.log(JSON.stringify(stats));
  return stats;
}
function* drawings() {
  const width = 110,
    height = 58;
  for (let f = 0; f < 600; f++) {
    const mask = new Uint8Array(width * height),
      data = new Uint8Array(width * height).fill(255);
    const x = 55 + 26 * Math.sin(f * 0.618),
      y = 29 + 8 * Math.cos(f * 0.17),
      r = 6 + (f % 7);
    const visible = f % 10 !== 0;
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const u = i + 0.5,
          v = j + 0.5,
          k = j * width + i;
        if (Math.hypot((u - 55) / 51, (v - 29) / 22) > 1) continue;
        mask[k] = 1;
        const noise = 7 * Math.sin(7.8 * f + 2.4 * i + 7.1 * j);
        const d = Math.hypot(u - x, (v - y) * 1.13);
        const glare = f % 4 === 0 && Math.hypot(u - x + r / 3, v - y + 2) < 2;
        data[k] = Math.round(
          !visible
            ? 100 + noise
            : glare
              ? 240
              : noise + Math.min(190, 18 + Math.max(0, d - r + 0.6) * 62),
        );
      }
    yield { gray: { width, height, data }, mask, label: visible ? [x, y] : null, eyeWidth: 102 };
  }
}
const synthetic = evaluate(drawings());
assert.equal(synthetic.original.accepted, 540);
assert.ok(synthetic.original.p95Px < 1);
// A local-only file of cropped, already labelled eyes, never a clinic chart.
// JSONL has width, height, data (8-bit grayscale), mask (0/1 aperture),
// eyeWidth in pixels, and label [x,y] in source-edge coordinates, or null.
// The tester controls the original file. Do not retain copies or log errors
// containing paths or fragments of the input.
if (inputs[0] === '--local-jsonl') {
  assert.ok(
    inputs.length === 3 && inputs[1] === '--consented',
    'Consent and an offline input file are required.',
  );
  try {
    const records = readFileSync(inputs[2], 'utf8').trim().split(/\r?\n/);
    const toCrop = (line) => {
      const row = JSON.parse(line);
      const { width, height, data, mask, eyeWidth, label } = row;
      if (
        Object.keys(row).length !== 6 ||
        ![width, height].every((v) => Number.isInteger(v) && v >= 24 && v <= 1024) ||
        !Array.isArray(data) ||
        !Array.isArray(mask) ||
        data.length !== width * height ||
        mask.length !== data.length ||
        !data.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ||
        !mask.every((v) => v === 0 || v === 1) ||
        !mask.includes(1) ||
        !Number.isFinite(eyeWidth) ||
        eyeWidth <= 0 ||
        eyeWidth > width ||
        !(
          label === null ||
          (Array.isArray(label) &&
            label.length === 2 &&
            label.every((v, i) => Number.isFinite(v) && v >= 0 && v < (i ? height : width)))
        )
      )
        throw Error();
      const pixels = Uint8Array.from(data, (v, i) => (mask[i] ? v : 255));
      return {
        gray: { width, height, data: pixels },
        mask: Uint8Array.from(mask),
        eyeWidth,
        label,
      };
    };
    evaluate(records.map(toCrop));
  } catch {
    console.error('Cannot analyse the local eye samples. Check file format.');
    process.exitCode = 1;
  }
  inputs.length = 0;
}
assert.equal(inputs.length % 2, 0);
for (let j = 0; j < inputs.length; j += 2) {
  const labels = readFileSync(inputs[j + 1], 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/).map(Number));
  const meta = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,nb_frames',
      '-of',
      'json',
      inputs[j],
    ]),
  ).streams[0];
  assert.ok(meta.width === 640 && meta.height === 480 && Number(meta.nb_frames) === labels.length);
  // Fixed sampling and field of view. Labels are used only after detection.
  const step = 10,
    width = 160,
    height = 120,
    size = width * height;
  const raw = execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-threads',
      '1',
      '-i',
      inputs[j],
      '-vf',
      'select=not(mod(n\\,10)),scale=160:120:flags=area',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-',
    ],
    { maxBuffer: 128 * 1024 * 1024 },
  );
  assert.equal(raw.length, size * Math.ceil(labels.length / step));
  evaluate(
    Array.from({ length: raw.length / size }, (_, i) => {
      const label = labels[i * step];
      assert.equal(label.length, 2);
      return {
        gray: { width, height, data: raw.subarray(i * size, (i + 1) * size) },
        label: label[0] >= 0 && label[1] >= 0 ? label : null,
        scale: 4,
      };
    }),
  );
}
