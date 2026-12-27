import { strict as assert } from 'node:assert';

// Exercise the shipped pixel worker. Stand in for the detector on the private
// channel so that a late, mismatched or missing result is deterministic.
export async function checkFramePipeline(page) {
  const cases = [
    'queue-index',
    'queue-time',
    'result-index',
    'result-time',
    'replace',
    'early',
    'early-duplicate',
    'early-replace',
    'early-result-time',
  ];
  for (const fault of cases) {
    const { sent, replies } = await page.evaluate(async (mode) => {
      const worker = new Worker('/vision/prepare.js');
      const { port1, port2 } = new MessageChannel();
      const stamp = (n) => ({ frameIndex: n, decodedPtsUs: 123000 + n * 16667 });
      const wrong = (n) => ({
        ...stamp(n),
        ...(mode.endsWith('index')
          ? { frameIndex: n + 1 }
          : { decodedPtsUs: stamp(n).decodedPtsUs + 1 }),
      });
      async function frame(n, prepare, color = 'white') {
        const canvas = document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const image = await createImageBitmap(canvas);
        worker.postMessage({ ...stamp(n), image, prepare, width: 1280, height: 720 }, [image]);
      }
      const sent = [],
        replies = [];
      let timer,
        firstReleased = false;
      try {
        await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(Error('Pixel worker timeout')), 10000);
          worker.onerror = () => reject(Error('Pixel worker failed to load'));
          worker.onmessage = ({ data }) => {
            replies.push(data);
            if (data.kind !== 'frame' || replies.length === 2) resolve();
            else if (mode === 'replace') worker.postMessage({ use: stamp(3) });
            else if (mode !== 'early') reject(Error('Unexpected frame for ' + mode));
          };
          port2.onmessage = async ({ data }) => {
            data.bitmap?.close();
            sent.push(data.frameIndex);
            if (data.frameIndex !== 1 && !firstReleased) {
              reject(Error('Detector ran a second job before returning the first'));
              return;
            }
            if ((mode === 'replace' || mode.startsWith('early')) && data.frameIndex === 1) {
              // Replace a dark image before authorising the next detection.
              // Neither the pending surface nor the repeat check can change.
              await frame(2, true, 'black');
              await frame(3, true);
              if (mode.startsWith('early')) {
                worker.postMessage({ use: stamp(3) });
                if (mode === 'early-duplicate') return worker.postMessage({ use: stamp(3) });
                if (mode === 'early-replace') return frame(4, true);
                // Withhold the first detector response while permission arrives.
                await new Promise((done) => setTimeout(done, 70));
              }
            }
            if (data.frameIndex === 1) firstReleased = true;
            const result = mode.includes('result') ? wrong(1) : stamp(data.frameIndex);
            port2.postMessage({ ...result, faces: [] });
          };
          worker.postMessage({ port: port1 }, [port1]);
          port2.postMessage({ indices: { left: [], right: [] } });
          const queued = mode.startsWith('queue');
          frame(1, queued).then(() => {
            if (queued) worker.postMessage({ use: wrong(1) });
          }, reject);
        });
        return { sent, replies };
      } finally {
        clearTimeout(timer);
        port2.close();
        worker.terminate();
      }
    }, fault);
    if (fault !== 'replace' && fault !== 'early') {
      assert.deepEqual(replies, [{ kind: 'error', where: 'identity' }], fault);
      assert.deepEqual(sent, fault.startsWith('queue') ? [] : [1], fault);
    } else {
      assert.deepEqual(sent, [1, 3]);
      assert.deepEqual(
        replies.map(({ frameIndex, frame, same }) => [frameIndex, frame.hint, same]),
        [
          [1, 'NO_FACE', false],
          [3, 'NO_FACE', true],
        ],
      );
    }
  }
  console.log(
    'Rejected mismatched indices and timestamps. Only approved frames advanced detection.',
  );
}

// Run two fresh, ordered detector instances on the same artificial images.
// The direct reference uses ImageData. Compare the actual landmarks used
// for the eyes, per-eye readings and repeat flags through the worker pair.
export async function checkDetectorTransfer(page) {
  const result = await page.evaluate(async () => {
    async function run(pipelined) {
      const detector = new Worker('/vision/worker.js');
      const prepare = pipelined ? new Worker('/vision/prepare.js') : undefined;
      const source = prepare ?? detector;
      const observations = [];
      const input = document.createElement('canvas');
      input.width = 1280;
      input.height = 960;
      const context = input.getContext('2d');
      context.scale(2, 2);
      let step;
      const reply = () =>
        new Promise((resolve, reject) => {
          const id = setTimeout(() => reject(Error('No model response')), 35000);
          step = (data) => {
            if (data.kind === 'inferred') return;
            clearTimeout(id);
            if (data.kind === 'error') reject(Error('Detector failure ' + data.where));
            else resolve(data);
          };
        });
      const message = ({ data }) => step(data);
      try {
        detector.onmessage = message;
        if (prepare) prepare.onmessage = message;
        const { kind } = await reply();
        if (kind !== 'ready') throw Error('Unexpected ready reply');
        if (prepare) {
          const lane = new MessageChannel();
          prepare.postMessage({ port: lane.port1 }, [lane.port1]);
          detector.postMessage({ port: lane.port2 }, [lane.port2]);
        }
        for (let frameIndex = 0; frameIndex < 14; frameIndex++) {
          const i = Math.floor(frameIndex / 2);
          const oval = (x, y, w, h, f) => {
            context.fillStyle = f;
            context.beginPath();
            context.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
            context.fill();
          };
          context.fillStyle = i === 6 ? '#080808' : '#bcdce3';
          context.fillRect(0, 0, 640, 480);
          if (i < 5) {
            oval(320, 240, 124, 147, '#efcba9');
            for (const x of [262, 378]) {
              oval(x, 218, 36, 15, '#faf8f7');
              oval(x + i - 2, 218, 11, 11, '#8f9f92');
              oval(x + i - 2, 218, 6, 6, '#151924');
            }
            oval(320, 256, 6, 10, '#be8a6a');
            oval(320, 310, 42, 5, '#994545');
            context.fillStyle = '#266161';
            context.fillRect(5 + i * 10, 20, 10, 18);
          }
          const decodedPtsUs = 1000000 + frameIndex * 16667;
          const image =
            typeof VideoFrame === 'function'
              ? new VideoFrame(input, { timestamp: decodedPtsUs })
              : await createImageBitmap(input);
          const done = reply();
          source.postMessage(
            { image, width: input.width, height: input.height, frameIndex, decodedPtsUs },
            [image],
          );
          const data = await done;
          if (data.frameIndex !== frameIndex || data.decodedPtsUs !== decodedPtsUs)
            throw Error('Response order');
          observations.push({ frame: data.frame, same: data.same });
        }
        return observations;
      } finally {
        detector.terminate();
        prepare?.terminate();
      }
    }
    const a = await run(false);
    const b = await run(true);
    return {
      ready: a.filter((f) => f.frame.hint === 'READY').length,
      repeated: a.filter((f) => f.same).length,
      differences: a.flatMap((f, i) => (JSON.stringify(f) === JSON.stringify(b[i]) ? [] : [i])),
      length: b.length,
    };
  });
  console.log('Original and transferred detector inputs', result);
  assert.equal(result.length, 14);
  assert.ok(result.ready > 0);
  assert.equal(result.repeated, 7);
  assert.deepEqual(result.differences, []);
}
