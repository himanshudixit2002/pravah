import { useCallback, useEffect, useState } from 'react';
import { Keyboard, Platform, type KeyboardEvent } from 'react-native';

export interface KeyboardState {
  readonly visible: boolean;
  /** Height of the keyboard in points, 0 when hidden. */
  readonly height: number;
  /** Animation duration the OS reported, so UI can match it. */
  readonly durationMs: number;
}

const HIDDEN: KeyboardState = { visible: false, height: 0, durationMs: 0 };

/**
 * Tracks the software keyboard. iOS reports `will*` events with a duration; Android only `did*`,
 * so the hook listens to whichever fires first on the platform.
 */
export function useKeyboard(): KeyboardState & { readonly dismiss: () => void } {
  const [state, setState] = useState<KeyboardState>(HIDDEN);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (event: KeyboardEvent) =>
      setState({
        visible: true,
        height: event.endCoordinates.height,
        durationMs: event.duration,
      });
    const onHide = (event: KeyboardEvent) =>
      setState({ visible: false, height: 0, durationMs: event.duration });
    const show = Keyboard.addListener(showEvent, onShow);
    const hide = Keyboard.addListener(hideEvent, onHide);
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const dismiss = useCallback(() => Keyboard.dismiss(), []);
  return { ...state, dismiss };
}
