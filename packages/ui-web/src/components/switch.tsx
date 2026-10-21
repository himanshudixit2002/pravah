'use client';

import {
  forwardRef,
  useId,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { cn } from '../lib/cn';

export interface SwitchProps extends ComponentPropsWithoutRef<typeof SwitchPrimitive.Root> {
  label?: ReactNode;
  description?: ReactNode;
  size?: 'sm' | 'md' | undefined;
}

export const Switch = forwardRef<ComponentRef<typeof SwitchPrimitive.Root>, SwitchProps>(
  ({ className, label, description, size = 'md', id, ...props }, ref) => {
    const generatedId = useId();
    const switchId = id ?? generatedId;
    const control = (
      <SwitchPrimitive.Root
        ref={ref}
        id={switchId}
        className={cn(
          'peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-xs',
          'duration-base ease-standard transition-colors',
          'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          'disabled:cursor-not-allowed disabled:opacity-50',
          'data-[state=checked]:bg-primary data-[state=unchecked]:bg-stone-300 dark:data-[state=unchecked]:bg-stone-700',
          size === 'sm' ? 'h-5 w-9' : 'h-6 w-11',
          className,
        )}
        {...props}
      >
        <SwitchPrimitive.Thumb
          className={cn(
            'pointer-events-none block rounded-full bg-background shadow-sm ring-0',
            'duration-base ease-emphasized transition-transform',
            size === 'sm'
              ? 'size-4 data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0'
              : 'size-5 data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0',
          )}
        />
      </SwitchPrimitive.Root>
    );
    if (!label) return control;
    return (
      <div className="flex min-h-11 items-center justify-between gap-4 py-2">
        <label
          htmlFor={switchId}
          className="grid cursor-pointer gap-0.5 select-none peer-disabled:cursor-not-allowed"
        >
          <span className="text-sm leading-5 font-medium text-foreground">{label}</span>
          {description ? (
            <span className="text-muted-foreground text-sm">{description}</span>
          ) : null}
        </label>
        {control}
      </div>
    );
  },
);
Switch.displayName = 'Switch';
