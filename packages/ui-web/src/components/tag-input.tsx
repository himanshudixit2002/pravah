'use client';

import {
  forwardRef,
  useId,
  useState,
  type KeyboardEvent,
  type ClipboardEvent,
  type HTMLAttributes,
} from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { touchHalo } from '../lib/touch-target';
import { inputVariants } from './input';

export interface TagInputLabels {
  remove: (tag: string) => string;
  placeholder: string;
  limitReached: (max: number) => string;
}

const DEFAULT_LABELS: TagInputLabels = {
  remove: (tag) => `Remove ${tag}`,
  placeholder: 'Add a tag and press Enter',
  limitReached: (max) => `Maximum ${max} tags`,
};

export interface TagInputProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange' | 'defaultValue'
> {
  value: readonly string[];
  onChange: (tags: string[]) => void;
  /** Return a message to reject a tag, or `null` to accept it. */
  validate?: ((tag: string, existing: readonly string[]) => string | null) | undefined;
  max?: number | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  /** Characters that commit a tag while typing. Enter always does. */
  separators?: readonly string[] | undefined;
  labels?: Partial<TagInputLabels> | undefined;
  id?: string | undefined;
  name?: string | undefined;
  'aria-describedby'?: string | undefined;
}

const DEFAULT_SEPARATORS = [',', ';'];

/** Chips input: Enter/comma adds, Backspace on empty removes the last, paste splits on separators. */
export const TagInput = forwardRef<HTMLInputElement, TagInputProps>(
  (
    {
      value,
      onChange,
      validate,
      max,
      disabled,
      invalid,
      separators = DEFAULT_SEPARATORS,
      labels: labelOverrides,
      id,
      name,
      className,
      'aria-describedby': ariaDescribedby,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const [draft, setDraft] = useState('');
    const [error, setError] = useState<string | null>(null);
    const full = max !== undefined && value.length >= max;

    const commit = (raw: string): boolean => {
      const tag = raw.trim();
      if (!tag) return false;
      if (full) {
        setError(labels.limitReached(max));
        return false;
      }
      if (value.includes(tag)) {
        setDraft('');
        return true;
      }
      const message = validate?.(tag, value) ?? null;
      if (message) {
        setError(message);
        return false;
      }
      onChange([...value, tag]);
      setDraft('');
      setError(null);
      return true;
    };

    const remove = (index: number) => {
      onChange(value.filter((_, i) => i !== index));
      setError(null);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter' || separators.includes(event.key)) {
        if (draft.trim()) {
          event.preventDefault();
          commit(draft);
        } else if (event.key !== 'Enter') {
          event.preventDefault();
        }
      } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
        remove(value.length - 1);
      }
    };

    const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
      const text = event.clipboardData.getData('text');
      const pattern = new RegExp(`[${separators.map((s) => `\\${s}`).join('')}\\n]`);
      if (!pattern.test(text)) return;
      event.preventDefault();
      const next = [...value];
      for (const part of text.split(pattern)) {
        const tag = part.trim();
        if (!tag || next.includes(tag)) continue;
        if (max !== undefined && next.length >= max) break;
        if (validate?.(tag, next)) continue;
        next.push(tag);
      }
      onChange(next);
      setDraft('');
    };

    return (
      <div className={cn('grid gap-1', className)} {...props}>
        <div
          className={cn(
            inputVariants({ size: 'md', state: invalid || error ? 'error' : 'default' }),
            'focus-within:border-ring focus-within:ring-ring/40 h-auto min-h-10 flex-wrap items-center gap-1.5 py-1.5 focus-within:ring-2',
            disabled && 'bg-muted cursor-not-allowed opacity-60',
          )}
        >
          {value.map((tag, index) => (
            <span
              key={tag}
              className="bg-secondary text-secondary-foreground motion-safe:animate-pop-in inline-flex h-7 items-center gap-1 rounded-md pr-1 pl-2 text-xs font-medium"
            >
              {tag}
              <button
                type="button"
                disabled={disabled}
                onClick={() => remove(index)}
                aria-label={labels.remove(tag)}
                className={cn(
                  'text-muted-foreground focus-visible:ring-ring relative flex size-5 items-center justify-center rounded-sm transition-colors outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2',
                  touchHalo,
                )}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <input
            ref={ref}
            id={inputId}
            name={name}
            value={draft}
            disabled={Boolean(disabled) || full}
            placeholder={
              full ? labels.limitReached(max) : value.length === 0 ? labels.placeholder : ''
            }
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError(null);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => {
              if (draft.trim()) commit(draft);
            }}
            aria-invalid={(invalid ?? error) ? true : undefined}
            aria-describedby={
              cn(ariaDescribedby, error && errorId) === ''
                ? undefined
                : cn(ariaDescribedby, error && errorId)
            }
            className="placeholder:text-muted-foreground min-w-24 flex-1 bg-transparent py-1 text-sm outline-none disabled:cursor-not-allowed"
          />
        </div>
        {error ? (
          <p id={errorId} role="alert" className="text-destructive text-xs">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);
TagInput.displayName = 'TagInput';
