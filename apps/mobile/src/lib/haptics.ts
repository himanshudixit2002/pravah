import { triggerHaptic, type HapticKind } from '@pravah/ui-native';

/**
 * App-level haptic vocabulary: screens name the moment, this table picks the feel, so every scan
 * or confirmation feels the same everywhere. Design-system controls already tap on press; these
 * are for outcomes the app decides (a scan was accepted, a redemption failed, ...).
 */
export const HAPTIC_EVENTS = {
  scanAccepted: 'success',
  scanRejected: 'error',
  actionConfirmed: 'success',
  actionFailed: 'error',
  attention: 'warning',
  modeSwitched: 'medium',
  selectionChanged: 'selection',
} as const satisfies Record<string, HapticKind>;

export type HapticEvent = keyof typeof HAPTIC_EVENTS;

export interface AppHaptics {
  play(event: HapticEvent): void;
  setEnabled(enabled: boolean): void;
  readonly enabled: boolean;
}

/** `trigger` is injectable so tests can assert the mapping without the native module. */
export function createAppHaptics(trigger: (kind: HapticKind) => void = triggerHaptic): AppHaptics {
  let enabled = true;
  return {
    play(event) {
      if (enabled) trigger(HAPTIC_EVENTS[event]);
    },
    setEnabled(next) {
      enabled = next;
    },
    get enabled() {
      return enabled;
    },
  };
}
