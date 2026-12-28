import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, type View } from 'react-native';
import { RevealInPage } from './navigation';

export const ReducedMotion = createContext(true);

export function useSystemMotionPreference() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let current = true;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      current = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (current) setReduced(value);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      listener.remove();
    };
  }, []);
  return reduced;
}

export function Reveal({
  children,
  scrollIntoView = false,
}: {
  children: ReactNode;
  scrollIntoView?: boolean;
}) {
  const reduced = useContext(ReducedMotion);
  const reveal = useContext(RevealInPage);
  const target = useRef<View>(null);
  const opened = useRef(false);
  const [amount] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) {
      amount.setValue(1);
      return;
    }
    const animation = Animated.timing(amount, {
      toValue: 1,
      duration: 165,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [amount, reduced]);
  return (
    <Animated.View
      ref={target}
      onLayout={
        scrollIntoView
          ? () => {
              if (!opened.current) {
                opened.current = true;
                reveal?.(target);
              }
            }
          : undefined
      }
      style={{
        opacity: amount.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }),
        transform: [
          { translateY: amount.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}
