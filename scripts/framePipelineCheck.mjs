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
