import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useHaptics } from '../hooks/useHaptics';
import { CheckIcon, ChevronIcon } from '../icons';
import { cn } from '../lib/cn';
import { tw } from '../theme/classes';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet } from './BottomSheet';
import { EmptyState } from './EmptyState';
import { Field, type FieldProps } from './Field';
import { SearchBar } from './SearchBar';
import { Text } from './Text';

export interface SelectOption<V extends string = string> {
  readonly value: V;
  readonly label: string;
  readonly description?: string | undefined;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

export interface SelectProps<V extends string> extends Omit<
  FieldProps,
  'children' | 'trailing' | 'className'
> {
  readonly options: readonly SelectOption<V>[];
  readonly value: V | null;
  readonly onChange: (value: V) => void;
  readonly placeholder?: string;
  /** Sheet title; defaults to the field label. */
  readonly sheetTitle?: string | undefined;
  readonly searchable?: boolean;
  readonly searchPlaceholder?: string;
  /** Shown when the search matches nothing. */
  readonly emptyLabel?: string;
  readonly closeLabel?: string;
  readonly className?: string;
  readonly testID?: string | undefined;
}

const SHEET_SNAP_POINTS: readonly number[] = [0.55, 0.9];

/** A picker that opens a bottom sheet of radio-style options. Alias: `Picker`. */
export function Select<V extends string>({
  options,
  value,
  onChange,
  placeholder = 'Select',
  sheetTitle,
  searchable = false,
  searchPlaceholder = 'Search',
  emptyLabel = 'No matches',
  closeLabel = 'Close',
  label,
  helperText,
  errorText,
  required,
  requiredIndicator,
  disabled,
  className,
  testID,
}: SelectProps<V>) {
  const { theme } = useTheme();
  const haptics = useHaptics();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((o) => o.value === value) ?? null;
  const invalid = Boolean(errorText);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLocaleLowerCase().includes(q) ||
        (o.description?.toLocaleLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <Field
      label={label}
      helperText={helperText}
      errorText={errorText}
      required={required}
      requiredIndicator={requiredIndicator}
      disabled={disabled}
      className={className}
    >
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={label ?? placeholder}
        accessibilityValue={{ text: selected?.label ?? placeholder }}
        accessibilityState={{ disabled: Boolean(disabled), expanded: open }}
        disabled={disabled}
        onPress={() => {
          haptics.selection();
          setOpen(true);
        }}
        testID={testID}
        className={cn(
          'h-11 flex-row items-center gap-2 rounded-lg border px-3',
          tw.card,
          invalid ? tw.borderDestructive : tw.borderInput,
        )}
      >
        {selected?.icon}
        <Text
          variant="body"
          tone={selected ? 'default' : 'muted'}
          numberOfLines={1}
          className="flex-1"
        >
          {selected?.label ?? placeholder}
        </Text>
        <ChevronIcon direction="down" color={theme.colors.mutedForeground} />
      </Pressable>

      <BottomSheet
        open={open}
        onClose={close}
        title={sheetTitle ?? label}
        snapPoints={SHEET_SNAP_POINTS}
        scrollable
        closeLabel={closeLabel}
      >
        {searchable ? (
          <View className="pb-3">
            <SearchBar
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              autoFocus
            />
          </View>
        ) : null}
        {visible.length === 0 ? (
          <EmptyState title={emptyLabel} fill={false} />
        ) : (
          <View accessibilityRole="radiogroup">
            {visible.map((option) => {
              const checked = option.value === value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityHint={option.description}
                  accessibilityState={{ checked, disabled: Boolean(option.disabled) }}
                  disabled={option.disabled}
                  onPress={() => {
                    haptics.selection();
                    onChange(option.value);
                    close();
                  }}
                  className={cn(
                    'min-h-14 flex-row items-center gap-3 rounded-xl px-3 py-3',
                    checked && tw.secondary,
                    option.disabled && 'opacity-40',
                  )}
                >
                  {option.icon}
                  <View className="flex-1 gap-0.5">
                    <Text variant="body" weight={checked ? 'semibold' : 'regular'}>
                      {option.label}
                    </Text>
                    {option.description ? (
                      <Text variant="bodySm" tone="muted">
                        {option.description}
                      </Text>
                    ) : null}
                  </View>
                  {checked ? (
                    <CheckIcon size={14} color={theme.colors.primary} strokeWidth={2.5} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        )}
      </BottomSheet>
    </Field>
  );
}

export { Select as Picker };
