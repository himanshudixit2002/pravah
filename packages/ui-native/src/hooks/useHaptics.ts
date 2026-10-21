import * as Haptics from 'expo-haptics';
import { useMemo } from 'react';

/** Every haptic the design system uses, named by intent so call sites read well. */
export type HapticKind =
  | 'none'
  | 'selection'
  | 'light'
  | 'medium'
  | 'heavy'
  | 'soft'
  | 'rigid'
  | 'success'
  | 'warning'
  | 'error';

const IMPACTS: Partial<Record<HapticKind, Haptics.ImpactFeedbackStyle>> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
  soft: Haptics.ImpactFeedbackStyle.Soft,
  rigid: Haptics.ImpactFeedbackStyle.Rigid,
};

const NOTIFICATIONS: Partial<Record<HapticKind, Haptics.NotificationFeedbackType>> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
};

const swallow = (): undefined => undefined;

/**
 * Fires a haptic and never throws: simulators, web and devices with haptics disabled reject the
 * promise, and a missing buzz must not break the interaction that asked for it.
 */
export function triggerHaptic(kind: HapticKind): void {
  if (kind === 'none') return;
  if (kind === 'selection') {
    void Haptics.selectionAsync().catch(swallow);
    return;
  }
  const impact = IMPACTS[kind];
  if (impact) {
    void Haptics.impactAsync(impact).catch(swallow);
    return;
  }
  const notification = NOTIFICATIONS[kind];
  if (notification) void Haptics.notificationAsync(notification).catch(swallow);
}

export interface HapticsApi {
  readonly trigger: (kind: HapticKind) => void;
  readonly selection: () => void;
  readonly impact: (kind?: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid') => void;
  readonly notify: (kind: 'success' | 'warning' | 'error') => void;
}

/** Stable haptic helpers; pass `enabled=false` to silence a component (e.g. inside a list). */
export function useHaptics(enabled = true): HapticsApi {
  return useMemo(() => {
    const trigger = (kind: HapticKind) => {
      if (enabled) triggerHaptic(kind);
    };
    return {
      trigger,
      selection: () => trigger('selection'),
      impact: (kind = 'light') => trigger(kind),
      notify: (kind) => trigger(kind),
    };
  }, [enabled]);
}
