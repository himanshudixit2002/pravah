import { useState, type Ref } from 'react';
import {
  TextInput,
  View,
  type TextInputFocusEvent,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { useDebouncedCallback } from '../hooks/useDebounce';
import { CloseIcon, SearchIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Spinner } from './Spinner';

export interface SearchBarProps extends Omit<
  TextInputProps,
  'style' | 'className' | 'value' | 'onChangeText'
> {
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  /** Debounced echo of `onChangeText`, for firing queries. */
  readonly onDebouncedChange?: ((text: string) => void) | undefined;
  readonly debounceMs?: number;
  readonly onSubmit?: ((text: string) => void) | undefined;
  readonly loading?: boolean;
  /** Shows a cancel button while focused or filled. */
  readonly onCancel?: (() => void) | undefined;
  readonly cancelLabel?: string;
  readonly clearLabel?: string;
  readonly className?: string | undefined;
  readonly ref?: Ref<TextInputInstance> | undefined;
}

/** A pill search field with clear, loading and cancel affordances. */
export function SearchBar({
  value,
  onChangeText,
  onDebouncedChange,
  debounceMs = 300,
  onSubmit,
  loading = false,
  onCancel,
  cancelLabel = 'Cancel',
  clearLabel = 'Clear search',
  placeholder = 'Search',
  accessibilityLabel,
  className,
  onFocus,
  onBlur,
  ...rest
}: SearchBarProps) {
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const debounced = useDebouncedCallback((text: string) => onDebouncedChange?.(text), debounceMs);

  const handleChange = (text: string) => {
    onChangeText(text);
    debounced(text);
  };
  const handleFocus = (event: TextInputFocusEvent) => {
    setFocused(true);
    onFocus?.(event);
  };
  const handleBlur = (event: TextInputFocusEvent) => {
    setFocused(false);
    onBlur?.(event);
  };

  return (
    <View className={cn('flex-row items-center gap-2', className)}>
      <View
        className={cn(
          'h-11 flex-1 flex-row items-center gap-2 rounded-full border px-3',
          tw.muted,
          focused ? tw.borderRing : 'border-transparent',
        )}
      >
        <SearchIcon color={theme.colors.mutedForeground} />
        <TextInput
          value={value}
          onChangeText={handleChange}
          onSubmitEditing={() => onSubmit?.(value)}
          onFocus={handleFocus}
          onBlur={handleBlur}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.mutedForeground}
          selectionColor={theme.colors.primary}
          cursorColor={theme.colors.primary}
          accessibilityLabel={accessibilityLabel ?? placeholder}
          accessibilityRole="search"
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="never"
          className={cn('h-full flex-1 py-0 font-sans text-base', tw.text)}
          {...rest}
        />
        {loading ? <Spinner size="sm" tone="muted" /> : null}
        {value.length > 0 && !loading ? (
          <IconButton
            size="sm"
            round
            variant="ghost"
            accessibilityLabel={clearLabel}
            haptic="selection"
            icon={<CloseIcon size={12} color={theme.colors.mutedForeground} />}
            onPress={() => handleChange('')}
          />
        ) : null}
      </View>
      {onCancel && (focused || value.length > 0) ? (
        <Button
          variant="link"
          size="sm"
          label={cancelLabel}
          onPress={onCancel}
          haptic="selection"
        />
      ) : null}
    </View>
  );
}
