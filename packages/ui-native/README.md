# @pravah/ui-native

The native design system for the Pravah Expo app: NativeWind components on the shared
`@pravah/design-tokens`, Reanimated motion on the UI thread, Skia for the signature moments,
haptics on key actions. Consumed just-in-time from `src/index.ts` (nothing is prebuilt).

## Setup in the app

1. Tailwind: `presets: [require('@pravah/design-tokens/tailwind-preset')]`, `darkMode: 'class'`
   (so `ThemeProvider` can override the system scheme) and add
   `'../../packages/ui-native/src/**/*.{ts,tsx}'` to `content`. The package ships its own
   `tailwind.config.js` for editor tooling.
2. Fonts: load `Inter`, `Manrope` and `JetBrainsMono` with `expo-font` under exactly those names
   (`requiredFontNames` lists them). Variable fonts are expected so `fontWeight` works.
3. Wrap the root in `GestureHandlerRootView` → `SafeAreaProvider` → `ThemeProvider` →
   `ToastProvider`. `ThemeProvider` syncs NativeWind's `dark:` variants and subscribes once to the
   OS reduce-motion setting.
4. `react-native-worklets` is a transitive requirement of Reanimated 4 and is imported directly
   (`scheduleOnRN`); keep it in the app's dependencies.
5. Shared element transitions (`SharedElementImage` with a `sharedTransitionTag`) are off by
   default in Reanimated 4. Turn them on in the app's `package.json` and rebuild the native app:
   `"reanimated": { "staticFeatureFlags": { "ENABLE_SHARED_ELEMENT_TRANSITIONS": true } }`. Until
   then the component plays its fade-and-scale entrance instead of silently doing nothing.

```tsx
import { Button, SafeScreen, ThemeProvider, ToastProvider, useToast } from '@pravah/ui-native';

export default function Root() {
  return (
    <ThemeProvider defaultPreference="system">
      <ToastProvider>
        <Home />
      </ToastProvider>
    </ThemeProvider>
  );
}

function Home() {
  const toast = useToast();
  return (
    <SafeScreen scroll>
      <Button label="Issue invoice" onPress={() => toast.show({ title: 'Invoice sent', tone: 'success' })} />
    </SafeScreen>
  );
}
```

## What is here

- **Theme**: `ThemeProvider`, `useTheme()` (token object + mode + preference), `fonts`,
  `durations` / `easings` / `springs` / `staggers`, `tw` (light+dark class pairs).
- **Primitives**: `Text`, `Button`, `IconButton`, `PressableScale`, `Input`, `TextArea`,
  `MoneyInput`, `PhoneInput`, `OtpInput`, `SearchBar`, `Select`/`Picker`, `Checkbox`,
  `RadioGroup`/`Radio`, `Switch`, `Chip`, `Badge`, `Avatar`, `Card`, `ListItem`, `SectionHeader`,
  `Divider`, `Skeleton`/`SkeletonText`, `Spinner`, `EmptyState`, `ErrorState`, `ToastProvider`/
  `useToast`, `BottomSheet`, `Tabs`/`SegmentedControl`, `Stepper`, `Timeline`, `ProgressBar`,
  `Rating`, `Money`, `AnimatedNumber`, `KpiCard`, `CountdownTimer`, `PullToRefreshList`, `Image`,
  `QrCodeView`, `SafeScreen`.
- **Signature motion**: `VoucherCard` (flip, shine, ribbon, countdown), `ScratchCard` (Skia foil,
  grid-based reveal threshold, accessible Reveal button), `SpinWheel` (Skia segments, server-decided
  index, haptic ticks), `LiveDrawReveal`, `ConfettiBurst`, `SharedElementImage` (native shared
  transition when the app enables the Reanimated flag, fade/scale otherwise), `FadeIn`, `SlideIn`,
  `Stagger`.
- **Hooks**: `useHaptics`, `useKeyboard`, `useDebounce`/`useDebouncedCallback`,
  `useReducedMotion`.
- **Pure helpers** (unit-tested): countdown math, spin-wheel target angle, scratch coverage,
  money/phone/OTP parsing, theme resolution, relative time (i18n strings injected), `maskPhone`,
  QR module → path, bottom-sheet snapping, counter formatting, confetti particles.

## Rules the package follows

- **Animate only `transform` and `opacity`.** Fill bars use `scaleX`, sheets use `translateY`,
  shimmer is a sliding band. Layout props never animate.
- **Animations run on the UI thread** (Reanimated shared values, worklets, gesture callbacks).
  The only JS-thread animations are text that must change (countdown, live draw).
- **Reduced motion is honoured everywhere**: `useReducedMotion()` swaps transforms for fades,
  skips decorative loops (shimmer, pulses, shine, confetti) and shortens the wheel spin. Layout
  animations use Reanimated's `ReduceMotion.System` default.
- **Haptics on key actions**: buttons (light), destructive (medium), selection controls
  (selection), outcomes (success/error). `useHaptics(false)` silences a subtree.
- **Accessibility**: every control has a role, label and state; 44pt targets (hit slop fills in
  for smaller visuals); font scaling stays on; errors and toasts announce through live regions;
  gesture-only interactions have a button alternative (`ScratchCard`, `Rating`, `Stepper`).
- **No hard-coded copy**: every user-facing string is a prop with an English default; the app
  passes i18next strings. That includes screen-reader values (`Rating`'s `accessibilityValueText`).
- **Tokens only, no raw colours**: surfaces and text use `theme.colors.*` or the `tw` class pairs;
  overlays derive from palette tokens with `withAlpha` (`#rrggbbaa`). Control heights come from
  `controlHeight` / `controlHeightClass` (36 / 44 / 52pt); 52 has no step on the spacing scale, so
  it is an arbitrary `h-[52px]`. The sizes test pins every control class to a value that compiles,
  since NativeWind drops unknown classes without a warning.
- **No module-level side effects**: components register nothing on import, so they can be
  rendered in isolation by jest-expo tests in `apps/mobile`.

## Verification

```sh
pnpm --filter @pravah/ui-native typecheck
pnpm --filter @pravah/ui-native lint
pnpm --filter @pravah/ui-native test
```
