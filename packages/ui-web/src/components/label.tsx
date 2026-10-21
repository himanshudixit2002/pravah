'use client';

import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from 'react';
import { Label as LabelPrimitive } from 'radix-ui';
import { cn } from '../lib/cn';

export interface LabelProps extends ComponentPropsWithoutRef<typeof LabelPrimitive.Root> {
  /** Appends a required marker that screen readers announce as "required". */
  required?: boolean | undefined;
  requiredLabel?: string | undefined;
  /** Secondary hint rendered after the label, e.g. "(optional)". */
  hint?: string | undefined;
}

const DEFAULT_REQUIRED_LABEL = 'required';

export const Label = forwardRef<ComponentRef<typeof LabelPrimitive.Root>, LabelProps>(
  (
    { className, required, requiredLabel = DEFAULT_REQUIRED_LABEL, hint, children, ...props },
    ref,
  ) => (
    <LabelPrimitive.Root
      ref={ref}
      className={cn(
        'inline-flex items-center gap-1 text-sm leading-none font-medium text-foreground',
        'peer-disabled:cursor-not-allowed peer-disabled:opacity-60',
        className,
      )}
      {...props}
    >
      {children}
      {required ? (
        <span aria-hidden="true" className="text-destructive">
          *
        </span>
      ) : null}
      {required ? <span className="sr-only">{requiredLabel}</span> : null}
      {hint ? <span className="text-muted-foreground font-normal">{hint}</span> : null}
    </LabelPrimitive.Root>
  ),
);
Label.displayName = 'Label';
