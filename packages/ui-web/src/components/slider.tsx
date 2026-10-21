'use client';

import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from 'react';
import { Slider as SliderPrimitive } from 'radix-ui';
import { cn } from '../lib/cn';
import { touchHalo } from '../lib/touch-target';

export interface SliderProps extends ComponentPropsWithoutRef<typeof SliderPrimitive.Root> {
  /** Accessible name for each thumb, in order. */
  thumbLabels?: readonly string[] | undefined;
  /** Shows the current value(s) in a bubble above each thumb. */
  showValue?: boolean | undefined;
  formatValue?: ((value: number) => string) | undefined;
}

const DEFAULT_THUMB_LABEL = 'Value';

export const Slider = forwardRef<ComponentRef<typeof SliderPrimitive.Root>, SliderProps>(
  (
    { className, thumbLabels, showValue, formatValue = String, value, defaultValue, ...props },
    ref,
  ) => {
    const thumbs = value ?? defaultValue ?? [0];
    return (
      <SliderPrimitive.Root
        ref={ref}
        className={cn(
          'relative flex w-full touch-none items-center py-3 select-none',
          // The whole root is the pointer target; it reaches 44px tall on touch.
          'pointer-coarse:py-5',
          'data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col data-[orientation=vertical]:px-3 data-[orientation=vertical]:py-0 data-[orientation=vertical]:pointer-coarse:px-5',
          'data-disabled:opacity-50',
          className,
        )}
        value={value}
        defaultValue={defaultValue}
        {...props}
      >
        <SliderPrimitive.Track className="bg-muted relative h-1.5 w-full grow overflow-hidden rounded-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5">
          <SliderPrimitive.Range className="bg-primary absolute h-full data-[orientation=vertical]:w-full" />
        </SliderPrimitive.Track>
        {thumbs.map((thumbValue, index) => (
          <SliderPrimitive.Thumb
            key={index}
            aria-label={thumbLabels?.[index] ?? DEFAULT_THUMB_LABEL}
            className={cn(
              'group/thumb border-primary relative block size-5 rounded-full border-2 bg-background shadow-sm',
              'duration-fast ease-standard transition-[transform,box-shadow]',
              'focus-visible:ring-ring outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              'motion-reduce:hover:scale-100',
              'data-disabled:pointer-events-none',
              touchHalo,
            )}
          >
            {showValue ? (
              <span className="duration-fast pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 rounded-md bg-foreground px-2 py-0.5 text-xs font-medium whitespace-nowrap text-background tabular-nums opacity-0 transition-opacity group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100">
                {formatValue(thumbValue)}
              </span>
            ) : null}
          </SliderPrimitive.Thumb>
        ))}
      </SliderPrimitive.Root>
    );
  },
);
Slider.displayName = 'Slider';
