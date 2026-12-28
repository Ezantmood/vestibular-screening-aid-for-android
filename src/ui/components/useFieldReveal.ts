import { useCallback, useEffect, type RefObject } from 'react';
import { Keyboard, useWindowDimensions, type ScrollView, type View } from 'react-native';

export type FieldPage = {
  scroll: RefObject<ScrollView | null>;
  content: RefObject<View | null>;
  inset: number;
};

// Android may scroll just the input on focus. Measure the label, input and
// message together, relative to the first content view, not a moving offset.
export function useFieldReveal(
  page: FieldPage | null,
  target: RefObject<View | null> | null,
  issue?: string,
) {
  const { width, height, fontScale } = useWindowDimensions();
  const scroll = page?.scroll;
  const content = page?.content;
  const inset = page?.inset ?? 0;
  const reveal = useCallback(() => {
    const card = content?.current;
    const container = scroll?.current;
    const field = target?.current;
    if (!card || !container || !field) return;
    const valid = () =>
      container === scroll.current && card === content.current && field === target.current;
    container.getNativeScrollRef()?.measureInWindow((_x, _y, _w, available) => {
      if (!valid() || !available) return;
      field.measureLayout(card, (_, y, _width, h) => {
        if (!valid() || !h) return;
        const space = Math.max(0, (available - h) / 2);
        const clipped = Math.max(0, h - available);
        container.scrollTo({ y: Math.max(0, inset + y - space + clipped), animated: false });
      });
    });
  }, [content, scroll, inset, target]);
  useEffect(() => {
    if (!target) return;
    const frame = requestAnimationFrame(reveal);
    const keyboard = Keyboard.addListener('keyboardDidShow', reveal);
    return () => {
      cancelAnimationFrame(frame);
      keyboard.remove();
    };
  }, [width, height, fontScale, issue, target, reveal]);
  return reveal;
}
