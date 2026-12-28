import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  ScrollView,
  type View,
  type ViewStyle,
} from 'react-native';

type ReturnPoint = { y: number; row?: string };
const ReturnRow = createContext<{ row?: string; target: RefObject<View | null> } | null>(null);

export function useReturnRow(id?: string) {
  const destination = useContext(ReturnRow);
  return id && destination?.row === id ? destination.target : undefined;
}

export type RevealSection = (target: RefObject<View | null>) => void;
export const RevealInPage = createContext<RevealSection | null>(null);

// Move just enough to show an expanded section. Keep its heading visible
// when a large font makes the full section taller than a page.
export function useSectionScroll() {
  const scroll = useRef<ScrollView>(null);
  const offset = useRef(0);
  const remember = useCallback((y: number) => {
    offset.current = Math.max(0, y);
  }, []);
  const currentY = () => offset.current;
  const reveal: RevealSection = (target) => {
    const page = scroll.current;
    const row = target.current;
    if (!page || !row) return;
    page.getNativeScrollRef()?.measureInWindow((_, top, _width, height) => {
      if (page !== scroll.current || row !== target.current || !height) return;
      row.measureInWindow((_x, y, _w, h) => {
        if (page !== scroll.current || row !== target.current || !h) return;
        const distance = Math.min(y - top, Math.max(0, y + h - top - height));
        if (Math.abs(distance) > 1)
          page.scrollTo({ y: Math.max(0, offset.current + distance), animated: false });
      });
    });
  };
  return { scroll, currentY, remember, reveal };
}

// Keep only screen IDs, scroll offsets and row keys. Resolve any record from
// the current account's active vault on every render, including a return.
export function useScreenTrail<T>(screen: T, change: (value: T) => void) {
  const { scroll, currentY, remember, reveal } = useSectionScroll();
  const destination = useRef<View>(null);
  const [trail, setTrail] = useState<(ReturnPoint & { screen: T })[]>([]);
  const [restore, setRestore] = useState<ReturnPoint | null>(null);
  const push = (next: T, row?: string) => {
    const point = { screen, row, y: currentY() };
    setTrail((prev) => [...prev, point]);
    setRestore(null);
    remember(0);
    change(next);
  };
  const back = useCallback(
    (top = false) => {
      const destination = trail.at(-1);
      if (!destination) return;
      setTrail(trail.slice(0, -1));
      setRestore(top ? null : destination);
      remember(top ? 0 : destination.y);
      change(destination.screen);
    },
    [change, trail, remember],
  );
  const reset = useCallback(
    (next: T) => {
      setTrail([]);
      setRestore(null);
      remember(0);
      change(next);
    },
    [change, remember],
  );
  return {
    push,
    back,
    reset,
    canGoBack: trail.length > 0,
    restore,
    destination,
    scroll,
    remember,
    currentY,
    reveal,
  };
}

export function useAndroidBack(onBack: (() => void) | undefined) {
  useEffect(() => {
    if (!onBack) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
}

export function PageScroll({
  navigation,
  contentStyle,
  children,
}: {
  navigation: {
    restore: ReturnPoint | null;
    destination: RefObject<View | null>;
    scroll: RefObject<ScrollView | null>;
    remember: (y: number) => void;
    reveal: RevealSection;
  };
  contentStyle: ViewStyle;
  children: ReactNode;
}) {
  const { restore, scroll, remember, destination } = navigation;
  const restored = useRef(false);
  const frame = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );
  return (
    <ScrollView
      ref={scroll}
      testID="clinic-page"
      contentContainerStyle={contentStyle}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={(event) => {
        remember(event.nativeEvent.contentOffset.y);
      }}
      onContentSizeChange={() => {
        if (!restore || restored.current) return;
        restored.current = true;
        scroll.current?.scrollTo({ y: restore.y, animated: false });
        frame.current = requestAnimationFrame(() => {
          const row = destination.current;
          if (!row) return;
          row.focus();
          AccessibilityInfo.sendAccessibilityEvent?.(row, 'focus');
        });
      }}
    >
      <ReturnRow.Provider value={{ row: restore?.row, target: destination }}>
        <RevealInPage.Provider value={navigation.reveal}>{children}</RevealInPage.Provider>
      </ReturnRow.Provider>
    </ScrollView>
  );
}
