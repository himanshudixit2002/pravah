'use client';

import {
  forwardRef,
  useId,
  useRef,
  type ClipboardEvent,
  type HTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';

export interface OtpInputLabels {
  group: string;
  digit: (index: number, total: number) => string;
}

const DEFAULT_LABELS: OtpInputLabels = {
  group: 'One-time code',
  digit: (index, total) => `Digit ${index} of ${total}`,
};

export interface OtpInputProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Fires once every box is filled. */
  onComplete?: ((value: string) => void) | undefined;
  length?: number | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  /** Masks digits (for PIN entry). */
  secret?: boolean | undefined;
  labels?: Partial<OtpInputLabels> | undefined;
  name?: string | undefined;
}

/** Six boxes that behave like one field: type, paste a whole code, Backspace walks left, arrows move. */
export const OtpInput = forwardRef<HTMLDivElement, OtpInputProps>(
  (
    {
      value,
      onValueChange,
      onComplete,
      length = 6,
      disabled,
      invalid,
      secret,
      labels: labelOverrides,
      name,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const groupId = useId();
    const inputsRef = useRef<(HTMLInputElement | null)[]>([]);
    const digits = Array.from({ length }, (_, index) => value[index] ?? '');

    const focusAt = (index: number) => {
      const target = inputsRef.current[Math.max(0, Math.min(length - 1, index))];
      target?.focus();
      target?.select();
    };

    const update = (next: string) => {
      const clean = next.replace(/\D/g, '').slice(0, length);
      onValueChange(clean);
      if (clean.length === length) onComplete?.(clean);
    };

    const onInput = (index: number, raw: string) => {
      const incoming = raw.replace(/\D/g, '');
      if (!incoming) return;
      // Typing into a filled box, or autofill delivering several digits at once.
      const next = (value.slice(0, index) + incoming + value.slice(index + incoming.length)).slice(
        0,
        length,
      );
      update(next);
      focusAt(index + incoming.length);
    };

    const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Backspace') {
        event.preventDefault();
        if (digits[index]) {
          update(value.slice(0, index) + value.slice(index + 1));
          focusAt(index);
        } else if (index > 0) {
          update(value.slice(0, index - 1) + value.slice(index));
          focusAt(index - 1);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        focusAt(index - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        focusAt(index + 1);
      } else if (event.key === 'Delete') {
        event.preventDefault();
        update(value.slice(0, index) + value.slice(index + 1));
      }
    };

    const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
      if (!pasted) return;
      update(pasted);
      focusAt(pasted.length);
    };

    return (
      <div
        ref={ref}
        role="group"
        aria-labelledby={`${groupId}-label`}
        className={cn('inline-flex items-center gap-2', className)}
        {...props}
      >
        <span id={`${groupId}-label`} className="sr-only">
          {labels.group}
        </span>
        {name ? <input type="hidden" name={name} value={value} /> : null}
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(node) => {
              inputsRef.current[index] = node;
            }}
            type={secret ? 'password' : 'text'}
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            pattern="[0-9]*"
            maxLength={length}
            value={digit}
            disabled={disabled}
            aria-label={labels.digit(index + 1, length)}
            aria-invalid={invalid ? true : undefined}
            onChange={(event) => onInput(index, event.target.value)}
            onKeyDown={(event) => onKeyDown(index, event)}
            onPaste={onPaste}
            onFocus={(event) => event.target.select()}
            className={cn(
              'border-input font-display size-11 rounded-md border bg-background text-center text-xl font-semibold text-foreground shadow-xs',
              'duration-fast ease-standard transition-[border-color,box-shadow,transform]',
              'focus-visible:border-ring focus-visible:ring-ring/40 outline-none focus-visible:scale-105 focus-visible:ring-2 motion-reduce:focus-visible:scale-100',
              'disabled:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
              'aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30',
              'dark:bg-card',
              digit && 'border-primary/60',
            )}
          />
        ))}
      </div>
    );
  },
);
OtpInput.displayName = 'OtpInput';
