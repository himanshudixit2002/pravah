import { createContext, useContext, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Provided by `ThemeProvider` so the app subscribes to the system setting once. */
export const ReducedMotionContext = createContext<boolean | null>(null);

const swallow = (): undefined => undefined;

/**
 * Subscribes to the OS "reduce motion" setting. Unlike Reanimated's hook this re-renders when the
 * setting changes while the app is open.
 */
export function useReducedMotionSubscription(enabled: boolean): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduced(value);
      })
      .catch(swallow);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, [enabled]);
  return reduced;
}

/**
 * True when the person asked the OS for less motion. Components use it to swap transforms for
 * opacity fades and to skip decorative loops. Reads the provider when present, otherwise subscribes.
 */
export function useReducedMotion(): boolean {
  const fromProvider = useContext(ReducedMotionContext);
  const local = useReducedMotionSubscription(fromProvider === null);
  return fromProvider ?? local;
}
