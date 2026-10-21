import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeInUp,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { zIndex } from '@pravah/design-tokens';
import { useHaptics } from '../hooks/useHaptics';
import { CloseIcon, DotIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { durations, springs } from '../theme/motion';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Text } from './Text';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface ToastOptions {
  readonly title: string;
  readonly description?: string | undefined;
  readonly tone?: ToastTone;
  /** Auto-dismiss after this many ms; `0` keeps it until dismissed. Default 4000 (8000 for danger). */
  readonly durationMs?: number;
  readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
  /** Replace an existing toast with the same id instead of stacking. */
  readonly id?: string;
}

interface ToastRecord extends ToastOptions {
  readonly id: string;
  readonly tone: ToastTone;
}

export interface ToastApi {
  readonly show: (options: ToastOptions) => string;
  readonly dismiss: (id: string) => void;
  readonly dismissAll: () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export interface ToastProviderProps {
  readonly children: ReactNode;
  /** Visible toasts at once; older ones are dropped. Default 3. */
  readonly maxVisible?: number;
  /** Screen-reader label for the dismiss button. Default "Dismiss". */
  readonly dismissLabel?: string;
}

const DEFAULT_DURATION = 4000;
const DANGER_DURATION = 8000;
const SWIPE_DISMISS = -40;

/**
 * Mount once near the root (inside the gesture-handler root). Toasts stack under the status bar,
 * animate in/out on the UI thread, announce themselves to screen readers and swipe up to dismiss.
 */
export function ToastProvider({
  children,
  maxVisible = 3,
  dismissLabel = 'Dismiss',
}: ToastProviderProps) {
  const [toasts, setToasts] = useState<readonly ToastRecord[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const counter = useRef(0);
  const haptics = useHaptics();

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      counter.current += 1;
      const tone = options.tone ?? 'neutral';
      const id = options.id ?? `toast-${counter.current}`;
      const record: ToastRecord = { ...options, id, tone };
      setToasts((prev) => [...prev.filter((t) => t.id !== id), record].slice(-maxVisible));
      const duration =
        options.durationMs ?? (tone === 'danger' ? DANGER_DURATION : DEFAULT_DURATION);
      const existing = timers.current.get(id);
      if (existing) clearTimeout(existing);
      if (duration > 0)
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), duration),
        );
      AccessibilityInfo.announceForAccessibility(
        options.description ? `${options.title}. ${options.description}` : options.title,
      );
      haptics.trigger(
        tone === 'success'
          ? 'success'
          : tone === 'danger'
            ? 'error'
            : tone === 'warning'
              ? 'warning'
              : 'light',
      );
      return id;
    },
    [dismiss, maxVisible, haptics],
  );

  const dismissAll = useCallback(() => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss, dismissAll }), [show, dismiss, dismissAll]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismiss} dismissLabel={dismissLabel} />
    </ToastContext.Provider>
  );
}

/** Access the toast queue. Throws outside a `ToastProvider` so the omission is caught early. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside a ToastProvider');
  return api;
}

function ToastHost({
  toasts,
  onDismiss,
  dismissLabel,
}: {
  readonly toasts: readonly ToastRecord[];
  readonly onDismiss: (id: string) => void;
  readonly dismissLabel: string;
}) {
  const insets = useSafeAreaInsets();
  if (toasts.length === 0) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: insets.top + 8,
        left: 16,
        right: 16,
        zIndex: zIndex.toast,
        gap: 8,
      }}
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} dismissLabel={dismissLabel} />
      ))}
    </View>
  );
}

function ToastItem({
  toast,
  onDismiss,
  dismissLabel,
}: {
  readonly toast: ToastRecord;
  readonly onDismiss: (id: string) => void;
  readonly dismissLabel: string;
}) {
  const { theme } = useTheme();
  const translateY = useSharedValue(0);
  const dismiss = () => onDismiss(toast.id);

  const pan = usePanGesture({
    activeOffsetY: [-6, 6],
    onUpdate: (event) => {
      'worklet';
      translateY.set(Math.min(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      if (event.translationY < SWIPE_DISMISS || event.velocityY < -800) {
        translateY.set(
          withTiming(-120, { duration: durations.fast }, (finished) => {
            'worklet';
            if (finished) scheduleOnRN(dismiss);
          }),
        );
      } else {
        translateY.set(withSpring(0, springs.snappy));
      }
    },
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.get() }] }));
  const accent = {
    neutral: theme.colors.mutedForeground,
    success: theme.colors.success,
    warning: theme.colors.warning,
    danger: theme.colors.destructive,
    info: theme.colors.info,
  }[toast.tone];

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={FadeInUp.duration(durations.base)}
        exiting={FadeOutUp.duration(durations.fast)}
        layout={LinearTransition.duration(durations.base)}
        accessibilityRole={toast.tone === 'danger' ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        style={[
          {
            borderRadius: theme.radii.xl,
            backgroundColor: theme.colors.popover,
            borderWidth: 1,
            borderColor: theme.colors.border,
            ...theme.shadows.lg,
          },
          style,
        ]}
      >
        <Pressable
          accessibilityLabel={
            toast.description ? `${toast.title}. ${toast.description}` : toast.title
          }
          onPress={toast.action ? undefined : dismiss}
          className={cn('flex-row items-start gap-3 p-3 pl-4', tw.popover, 'rounded-xl')}
        >
          <View className="pt-1.5">
            <DotIcon size={8} color={accent} />
          </View>
          <View className="flex-1 gap-0.5">
            <Text variant="label" weight="semibold">
              {toast.title}
            </Text>
            {toast.description ? (
              <Text variant="bodySm" tone="muted">
                {toast.description}
              </Text>
            ) : null}
            {toast.action ? (
              <View className="mt-1 -ml-3">
                <Button
                  variant="link"
                  size="sm"
                  label={toast.action.label}
                  onPress={() => {
                    toast.action?.onPress();
                    dismiss();
                  }}
                />
              </View>
            ) : null}
          </View>
          <IconButton
            size="sm"
            round
            accessibilityLabel={dismissLabel}
            haptic="none"
            onPress={dismiss}
            icon={<CloseIcon size={10} color={theme.colors.mutedForeground} />}
          />
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}
