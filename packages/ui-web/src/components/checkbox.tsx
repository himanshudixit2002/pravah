'use client';

import {
  forwardRef,
  useId,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { Checkbox as CheckboxPrimitive } from 'radix-ui';
import { Check, Minus } from 'lucide-react';
import { cn } from '../lib/cn';

export interface CheckboxProps extends ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> {
  /** Renders a clickable label next to the box with a 44px hit area. */
  label?: ReactNode;
  description?: ReactNode;
  invalid?: boolean | undefined;
}

export const Checkbox = forwardRef<ComponentRef<typeof CheckboxPrimitive.Root>, CheckboxProps>(
  ({ className, label, description, invalid, id, ...props }, ref) => {
    const generatedId = useId();
    const checkboxId = id ?? generatedId;
    const box = (
      <CheckboxPrimitive.Root
        ref={ref}
        id={checkboxId}
        className={cn(
          'peer border-input flex size-5 shrink-0 items-center justify-center rounded-sm border bg-background shadow-xs',
          'duration-fast ease-standard transition-[background-color,border-color,box-shadow,transform]',
          'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          'hover:border-ring/60 active:scale-95 motion-reduce:active:scale-100',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
          'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
          'aria-invalid:border-destructive',
          'dark:bg-card',
          className,
        )}
        aria-invalid={invalid ? true : props['aria-invalid']}
        {...props}
      >
        <CheckboxPrimitive.Indicator className="motion-safe:animate-pop-in flex items-center justify-center text-current">
          {props.checked === 'indeterminate' ? (
            <Minus className="size-3.5" strokeWidth={3} />
          ) : (
            <Check className="size-3.5" strokeWidth={3} />
          )}
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
    );
    if (!label) return box;
    return (
      <div className="flex min-h-11 items-start gap-3 py-2">
        <div className="flex h-5 items-center">{box}</div>
        <label
          htmlFor={checkboxId}
          className="grid cursor-pointer gap-0.5 select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
        >
          <span className="text-sm leading-5 font-medium text-foreground">{label}</span>
          {description ? (
            <span className="text-muted-foreground text-sm">{description}</span>
          ) : null}
        </label>
      </div>
    );
  },
);
Checkbox.displayName = 'Checkbox';
