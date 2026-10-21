// Theme
export {
  ThemeProvider,
  useTheme,
  type ThemeContextValue,
  type ThemeProviderProps,
} from './theme/ThemeProvider';
export {
  fonts,
  fontStyle,
  fontWeights,
  requiredFontNames,
  type FontFamilyKey,
  type FontWeightKey,
} from './theme/fonts';
export { durations, easings, springs, staggers, timing } from './theme/motion';
export { tw } from './theme/classes';
export {
  MIN_TOUCH_TARGET,
  controlHeight,
  controlHeightClass,
  controlWidthClass,
  sizeClassToPx,
  touchSlop,
  type ControlSize,
} from './theme/sizes';
export {
  THEME_PREFERENCES,
  invertThemeMode,
  isThemePreference,
  resolveThemeMode,
  type ThemePreference,
} from './lib/theme';

// Primitives
export {
  Text,
  type TextProps,
  type TextTone,
  type TextVariant,
  type TextWeight,
} from './components/Text';
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from './components/Button';
export {
  IconButton,
  type IconButtonProps,
  type IconButtonSize,
  type IconButtonVariant,
} from './components/IconButton';
export { PressableScale, type PressableScaleProps } from './components/PressableScale';
export { Field, type FieldProps } from './components/Field';
export { Input, type InputProps, type InputSize } from './components/Input';
export { TextArea, type TextAreaProps } from './components/TextArea';
export { MoneyInput, type MoneyInputProps } from './components/MoneyInput';
export { PhoneInput, type PhoneInputProps } from './components/PhoneInput';
export { OtpInput, type OtpInputProps } from './components/OtpInput';
export { SearchBar, type SearchBarProps } from './components/SearchBar';
export { Picker, Select, type SelectOption, type SelectProps } from './components/Select';
export { Checkbox, type CheckboxProps } from './components/Checkbox';
export { Radio, RadioGroup, type RadioGroupProps, type RadioProps } from './components/Radio';
export { Switch, type SwitchProps } from './components/Switch';
export { Chip, type ChipProps, type ChipSize } from './components/Chip';
export {
  Badge,
  type BadgeProps,
  type BadgeSize,
  type BadgeTone,
  type BadgeVariant,
} from './components/Badge';
export { Avatar, type AvatarProps, type AvatarSize, type AvatarStatus } from './components/Avatar';
export { Card, type CardPadding, type CardProps, type CardVariant } from './components/Card';
export { ListItem, type ListItemProps } from './components/ListItem';
export { SectionHeader, type SectionHeaderProps } from './components/SectionHeader';
export { Divider, type DividerProps } from './components/Divider';
export {
  Skeleton,
  SkeletonText,
  type SkeletonProps,
  type SkeletonTextProps,
} from './components/Skeleton';
export {
  Spinner,
  type SpinnerProps,
  type SpinnerSize,
  type SpinnerTone,
} from './components/Spinner';
export { EmptyState, type EmptyStateAction, type EmptyStateProps } from './components/EmptyState';
export { ErrorState, type ErrorStateProps } from './components/ErrorState';
export {
  ToastProvider,
  useToast,
  type ToastApi,
  type ToastOptions,
  type ToastProviderProps,
  type ToastTone,
} from './components/Toast';
export { BottomSheet, type BottomSheetProps } from './components/BottomSheet';
export {
  SegmentedControl,
  Tabs,
  type SegmentedControlProps,
  type TabOption,
  type TabsProps,
} from './components/Tabs';
export { Stepper, type StepperProps } from './components/Stepper';
export {
  Timeline,
  type TimelineItem,
  type TimelineProps,
  type TimelineStatus,
} from './components/Timeline';
export { ProgressBar, type ProgressBarProps, type ProgressTone } from './components/ProgressBar';
export { Rating, type RatingProps } from './components/Rating';
export { Money, type MoneyProps } from './components/Money';
export { AnimatedNumber, type AnimatedNumberProps } from './components/AnimatedNumber';
export { KpiCard, type KpiCardProps } from './components/KpiCard';
export {
  CountdownTimer,
  type CountdownLabels,
  type CountdownTimerProps,
} from './components/CountdownTimer';
export {
  PullToRefreshList,
  type ListStatus,
  type PullToRefreshListProps,
} from './components/PullToRefreshList';
export { Image, type ImageProps } from './components/Image';
export { QrCodeView, type QrCodeViewProps } from './components/QrCodeView';
export { SafeScreen, type SafeScreenProps } from './components/SafeScreen';

// Signature motion
export { VoucherCard, type VoucherCardProps, type VoucherStatus } from './motion/VoucherCard';
export { ScratchCard, type ScratchCardProps } from './motion/ScratchCard';
export { SpinWheel, type SpinWheelProps, type SpinWheelSegment } from './motion/SpinWheel';
export { LiveDrawReveal, type LiveDrawRevealProps } from './motion/LiveDrawReveal';
export { ConfettiBurst, type ConfettiBurstProps } from './motion/ConfettiBurst';
export { SharedElementImage, type SharedElementImageProps } from './motion/SharedElementImage';
export {
  FadeIn,
  SlideIn,
  Stagger,
  type FadeInProps,
  type SlideDirection,
  type SlideInProps,
  type StaggerProps,
} from './motion/transitions';

// Icons (internal glyphs, exported for apps that want to match them)
export {
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  DotIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  TriangleIcon,
  type ChevronDirection,
  type IconProps,
} from './icons';

// Hooks
export { triggerHaptic, useHaptics, type HapticKind, type HapticsApi } from './hooks/useHaptics';
export { useKeyboard, type KeyboardState } from './hooks/useKeyboard';
export { useDebounce, useDebouncedCallback } from './hooks/useDebounce';
export { ReducedMotionContext, useReducedMotion } from './hooks/useReducedMotion';

// Utilities (pure, also used by the components)
export { cn } from './lib/cn';
export {
  englishRelativeTimeStrings,
  formatRelativeTime,
  type FormatRelativeTimeOptions,
  type RelativeTimeStrings,
} from './lib/relative-time';
export { maskPhone } from './lib/mask-phone';
export {
  countdownParts,
  formatCountdown,
  msUntilNextSecond,
  toEpochMs,
  type CountdownParts,
  type FormatCountdownOptions,
} from './lib/countdown';
export {
  formatCompact,
  formatCounter,
  groupDigits,
  type CounterFormat,
  type DigitGrouping,
} from './lib/number-format';
export { moneyToText, parseMoneyText, sanitizeMoneyText } from './lib/money-input';
export { formatNationalDigits, phoneFromDigits, sanitizePhoneDigits } from './lib/phone-input';
export { otpActiveIndex, otpCells, sanitizeOtp } from './lib/otp';
export { qrModuleCount, qrModulesToPath } from './lib/qr';
export {
  segmentCenterAngle,
  segmentIndexAtRotation,
  segmentSweep,
  targetRotation,
  type TargetRotationInput,
} from './lib/spin-wheel';
export {
  DEFAULT_REVEAL_THRESHOLD,
  createScratchGrid,
  isRevealThresholdReached,
  markScratch,
  scratchedFraction,
  type ScratchGrid,
} from './lib/scratch';
export { clamp, lerp, normalizeDegrees, roundToStep, toRadians } from './lib/math';
export { initials, stableBucket } from './lib/avatar';
export { withAlpha } from './lib/color';
export { clampRating, ratingFromPosition, ratingValueText, starFill } from './lib/rating';
