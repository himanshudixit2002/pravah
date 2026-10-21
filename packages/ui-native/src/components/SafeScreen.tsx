import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  View,
  type ScrollViewProps,
  type ViewProps,
} from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';

export interface SafeScreenProps extends ViewProps {
  /** Safe-area edges to pad. Default top and bottom; tab screens usually pass `['top']`. */
  readonly edges?: readonly Edge[];
  /** Wrap content in a ScrollView that dismisses the keyboard on drag. */
  readonly scroll?: boolean;
  readonly scrollProps?: ScrollViewProps | undefined;
  /** Horizontal padding on the content. Default true. */
  readonly padded?: boolean;
  /** Push content above the keyboard. Default true when `scroll` is on. */
  readonly keyboardAvoiding?: boolean | undefined;
  readonly children?: ReactNode;
}

/**
 * Screen container: themed background, status bar style that follows the theme, safe-area
 * padding on the chosen edges, optional scrolling and keyboard avoidance.
 */
export function SafeScreen({
  edges = ['top', 'bottom'],
  scroll = false,
  scrollProps,
  padded = true,
  keyboardAvoiding,
  className,
  style,
  children,
  ...rest
}: SafeScreenProps) {
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const padding = {
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
  };
  const avoid = keyboardAvoiding ?? scroll;

  const body = scroll ? (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
      contentContainerClassName={cn('flex-grow', padded && 'px-4')}
      {...scrollProps}
    >
      {children}
    </ScrollView>
  ) : (
    <View className={cn('flex-1', padded && 'px-4')}>{children}</View>
  );

  return (
    <View className={cn('flex-1', tw.background, className)} style={[padding, style]} {...rest}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      {avoid ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={insets.top}
          style={{ flex: 1 }}
        >
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </View>
  );
}
