import { useLayoutEffect, useRef } from 'react';
import type { Lang } from '../../src/clinic/types';
import { tr } from '../../web/ui';
import { STALE_ANALYSIS_MS, type LiveStream } from './liveStream';
import { PreviewMarkers } from './previewMarkers';

// Write the two marker positions when the worker replies. The browser can
// paint them together at the next refresh, without an extra React render.
export function EyeMarkers({
  source,
  width,
  height,
  mirror,
  lang,
}: {
  source: LiveStream;
  width: number;
  height: number;
  mirror: boolean;
  lang: Lang;
}) {
  const tx = tr(lang);
  const left = useRef<HTMLSpanElement>(null);
  const right = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const preview = new PreviewMarkers();
    const nodes = { left: left.current!, right: right.current! };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = (node: HTMLSpanElement) => {
      node.hidden = true;
      node.className = '';
    };
    const clear = () => {
      preview.reset();
      hide(nodes.left);
      hide(nodes.right);
    };
    const unsubscribe = source.watchMarkers((item) => {
      clearTimeout(timer);
      if (!item?.eyes) return clear();
      const remaining = STALE_ANALYSIS_MS - (performance.now() - item.receivedMs);
      if (remaining <= 0) return clear();
      let visible = 0;
      for (const side of ['left', 'right'] as const) {
        const node = nodes[side];
        const eye = item.eyes.find((e) => e.eyeSide === side);
        const pos = eye && preview.read(eye, width, height, mirror);
        if (!pos) {
          hide(node);
          continue;
        }
        if (node.hidden) {
          node.className = 'eye-mark ' + side;
          node.hidden = false;
        }
        node.style.left = pos.x * 100 + '%';
        node.style.top = pos.y * 100 + '%';
        visible++;
      }
      if (visible) {
        source.noteMarker(item.frameIndex, performance.now());
        timer = setTimeout(clear, remaining);
      }
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
      clear();
    };
  }, [source, width, height, mirror]);
  return (
    <>
      <span hidden ref={left}>
        <b>{tx('Left', 'Trái')}</b>
      </span>
      <span hidden ref={right}>
        <b>{tx('Right', 'Phải')}</b>
      </span>
    </>
  );
}
