'use client';

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ForwardedRef,
  type ReactNode,
} from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { touchHalo } from '../lib/touch-target';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './popover';
import { Spinner } from './spinner';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string | undefined;
  icon?: ReactNode;
  disabled?: boolean | undefined;
  /** Extra search terms. */
  keywords?: readonly string[] | undefined;
  group?: string | undefined;
}

export interface ComboboxLabels {
  placeholder: string;
  searchPlaceholder: string;
  empty: string;
  loading: string;
  clear: string;
  remove: (label: string) => string;
  selectedCount: (count: number) => string;
}

const DEFAULT_LABELS: ComboboxLabels = {
  placeholder: 'Select…',
  searchPlaceholder: 'Search…',
  empty: 'No results',
  loading: 'Loading…',
  clear: 'Clear selection',
  remove: (label) => `Remove ${label}`,
  selectedCount: (count) => `${count} selected`,
};

interface ComboboxBaseProps {
  options: readonly ComboboxOption[];
  /** Called (debounced) as the user types; provide `loading` and new `options` in response. */
  onSearch?: ((query: string) => void | Promise<void>) | undefined;
  searchDebounceMs?: number | undefined;
  loading?: boolean | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  labels?: Partial<ComboboxLabels> | undefined;
  className?: string | undefined;
  contentClassName?: string | undefined;
  id?: string | undefined;
  /** Shows a clear button when something is selected. */
  clearable?: boolean | undefined;
  /** Chips shown inline for multi select; beyond this count a "+n" summary is used. */
  maxVisibleChips?: number | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  'aria-describedby'?: string | undefined;
}

export interface SingleComboboxProps extends ComboboxBaseProps {
  multi?: false | undefined;
  value: string | null;
  onValueChange: (value: string | null) => void;
}

export interface MultiComboboxProps extends ComboboxBaseProps {
  multi: true;
  value: readonly string[];
  onValueChange: (value: string[]) => void;
}

export type ComboboxProps = SingleComboboxProps | MultiComboboxProps;

function useDebouncedCallback(callback: ((query: string) => void) | undefined, delay: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (query: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current?.(query), delay);
  };
}

function assignRef<T>(ref: ForwardedRef<T>, node: T | null): void {
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
}

const smallControlClasses = cn(
  'text-muted-foreground flex items-center justify-center rounded-sm transition-colors outline-none',
  'focus-visible:ring-ring hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2',
  'disabled:pointer-events-none',
);

/**
 * Searchable select built on Popover + cmdk. Supports async option providers and multi select.
 * The field is a box holding the selection chips (each with its own remove button), the
 * `role="combobox"` trigger and a clear button as siblings, so no control nests inside another.
 * Keyboard: ArrowDown/Enter opens, arrows move, Enter selects, Escape closes, Backspace on the
 * trigger removes the last chip; chips can also be toggled off in the list.
 */
export const Combobox = forwardRef<HTMLButtonElement, ComboboxProps>((props, ref) => {
  const {
    options,
    onSearch,
    searchDebounceMs = 250,
    loading,
    disabled,
    invalid,
    labels: labelOverrides,
    className,
    contentClassName,
    id,
    clearable = true,
    maxVisibleChips = 3,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledby,
    'aria-describedby': ariaDescribedby,
  } = props;
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listId = `${triggerId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const setTriggerRef = (node: HTMLButtonElement | null) => {
    triggerRef.current = node;
    assignRef(ref, node);
  };
  const debouncedSearch = useDebouncedCallback(
    onSearch
      ? (q) => {
          void onSearch(q);
        }
      : undefined,
    searchDebounceMs,
  );
  const selected: readonly string[] = props.multi
    ? props.value
    : props.value === null
      ? []
      : [props.value];
  const selectedOptions = selected.map(
    (value) => options.find((option) => option.value === value) ?? { value, label: value },
  );

  const select = (value: string) => {
    if (props.multi) {
      const next = props.value.includes(value)
        ? props.value.filter((v) => v !== value)
        : [...props.value, value];
      props.onValueChange(next);
    } else {
      props.onValueChange(props.value === value ? null : value);
      setOpen(false);
    }
  };

  const clear = () => {
    if (props.multi) props.onValueChange([]);
    else props.onValueChange(null);
  };

  const groups = new Map<string, ComboboxOption[]>();
  for (const option of options) {
    const key = option.group ?? '';
    const list = groups.get(key) ?? [];
    list.push(option);
    groups.set(key, list);
  }

  const chips = props.multi ? selectedOptions.slice(0, maxVisibleChips) : [];
  const hiddenChips = props.multi ? selectedOptions.length - chips.length : 0;
  const showClear = clearable && selected.length > 0 && !disabled;

  const triggerContent =
    selectedOptions.length === 0 ? (
      <span className="text-muted-foreground truncate">{labels.placeholder}</span>
    ) : props.multi ? (
      // The chips are visible beside the trigger; the trigger's own value is read out here.
      <span className="sr-only">{selectedOptions.map((option) => option.label).join(', ')}</span>
    ) : (
      <span className="flex min-w-0 items-center gap-2 truncate">
        {selectedOptions[0]?.icon}
        {selectedOptions[0]?.label}
      </span>
    );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          data-disabled={disabled ? '' : undefined}
          data-invalid={invalid ? '' : undefined}
          className={cn(
            'border-input relative flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border bg-background py-1 pl-3 text-sm text-foreground shadow-xs',
            showClear ? 'pr-16 pointer-coarse:pr-20' : 'pr-9',
            'pointer-coarse:min-h-11',
            'duration-fast ease-standard transition-[border-color,box-shadow]',
            'has-[:focus-visible]:border-ring has-[:focus-visible]:ring-ring/40 has-[:focus-visible]:ring-2',
            'data-[disabled]:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60',
            'data-[invalid]:border-destructive',
            'dark:bg-card',
            className,
          )}
        >
          {chips.map((option) => (
            <span
              key={option.value}
              className="bg-secondary text-secondary-foreground inline-flex h-6 items-center gap-0.5 rounded-md pr-0.5 pl-2 text-xs font-medium"
            >
              {option.label}
              <button
                type="button"
                disabled={disabled}
                aria-label={labels.remove(option.label)}
                onClick={() => {
                  triggerRef.current?.focus();
                  select(option.value);
                }}
                className={cn(smallControlClasses, 'relative size-5', touchHalo)}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {hiddenChips > 0 ? (
            <span className="text-muted-foreground text-xs">+{hiddenChips}</span>
          ) : null}
          <PopoverTrigger asChild>
            <button
              ref={setTriggerRef}
              id={triggerId}
              type="button"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-haspopup="listbox"
              aria-label={ariaLabel}
              aria-labelledby={ariaLabelledby}
              aria-describedby={ariaDescribedby}
              aria-invalid={invalid ? true : undefined}
              disabled={disabled}
              className="flex min-h-8 min-w-24 flex-1 items-center gap-2 text-left outline-none disabled:cursor-not-allowed"
              onKeyDown={(event) => {
                if ((event.key === 'ArrowDown' || event.key === 'Enter') && !open) {
                  event.preventDefault();
                  setOpen(true);
                } else if (
                  event.key === 'Backspace' &&
                  props.multi &&
                  props.value.length > 0 &&
                  !open
                ) {
                  props.onValueChange(props.value.slice(0, -1));
                }
              }}
            >
              {triggerContent}
              {/* Positioned against the box so it stays at the right edge, yet clicks still open. */}
              <ChevronsUpDown
                className="text-muted-foreground absolute top-1/2 right-3 size-4 -translate-y-1/2"
                aria-hidden="true"
              />
            </button>
          </PopoverTrigger>
          {showClear ? (
            <button
              type="button"
              aria-label={labels.clear}
              onClick={() => {
                triggerRef.current?.focus();
                clear();
              }}
              className={cn(
                smallControlClasses,
                'absolute top-1/2 right-8 size-7 -translate-y-1/2',
                'pointer-coarse:right-9 pointer-coarse:size-11',
              )}
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className={cn('w-(--radix-popover-trigger-width) min-w-56 p-0', contentClassName)}
      >
        <CommandPrimitive
          shouldFilter={!onSearch}
          loop
          label={ariaLabel ?? labels.placeholder}
          className="flex flex-col"
        >
          <div className="border-border flex items-center gap-2 border-b px-3">
            <CommandPrimitive.Input
              value={query}
              onValueChange={(next) => {
                setQuery(next);
                debouncedSearch(next);
              }}
              placeholder={labels.searchPlaceholder}
              className="placeholder:text-muted-foreground h-10 flex-1 bg-transparent text-sm outline-none"
            />
            {loading ? <Spinner size="sm" tone="muted" label={labels.loading} /> : null}
          </div>
          <CommandPrimitive.List id={listId} className="max-h-64 overflow-y-auto p-1">
            {loading && options.length === 0 ? (
              <CommandPrimitive.Loading>
                <div className="text-muted-foreground px-2 py-6 text-center text-sm">
                  {labels.loading}
                </div>
              </CommandPrimitive.Loading>
            ) : null}
            <CommandPrimitive.Empty className="text-muted-foreground px-2 py-6 text-center text-sm">
              {labels.empty}
            </CommandPrimitive.Empty>
            {[...groups.entries()].map(([group, items]) => (
              <CommandPrimitive.Group
                key={group || '__default'}
                heading={group || undefined}
                className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold"
              >
                {items.map((option) => {
                  const isSelected = selected.includes(option.value);
                  return (
                    <CommandPrimitive.Item
                      key={option.value}
                      value={option.value}
                      keywords={[option.label, ...(option.keywords ?? [])]}
                      disabled={option.disabled ?? false}
                      onSelect={() => select(option.value)}
                      aria-selected={isSelected}
                      className={cn(
                        'relative flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none',
                        'pointer-coarse:min-h-11',
                        'data-[selected=true]:bg-muted data-[selected=true]:text-foreground',
                        'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-4 items-center justify-center',
                          isSelected ? 'text-primary' : 'text-transparent',
                        )}
                      >
                        <Check className="size-4" />
                      </span>
                      {option.icon}
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate">{option.label}</span>
                        {option.description ? (
                          <span className="text-muted-foreground truncate text-xs">
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                    </CommandPrimitive.Item>
                  );
                })}
              </CommandPrimitive.Group>
            ))}
          </CommandPrimitive.List>
          {props.multi && selected.length > 0 ? (
            <div className="border-border text-muted-foreground border-t px-3 py-2 text-xs">
              {labels.selectedCount(selected.length)}
            </div>
          ) : null}
        </CommandPrimitive>
      </PopoverContent>
    </Popover>
  );
});
Combobox.displayName = 'Combobox';
