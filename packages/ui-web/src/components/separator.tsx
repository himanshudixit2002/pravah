'use client';

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { Separator as SeparatorPrimitive } from 'radix-ui';
import { cn } from '../lib/cn';

export interface SeparatorProps extends ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root> {
  /** Inline label, e.g. "or". */
  children?: ReactNode;
}

export const Separator = forwardRef<ComponentRef<typeof SeparatorPrimitive.Root>, SeparatorProps>(
  ({ className, orientation = 'horizontal', decorative = true, children, ...props }, ref) => {
    if (children && orientation === 'horizontal') {
      return (
        <div className={cn('flex items-center gap-3', className)} role="presentation">
          <SeparatorPrimitive.Root decorative className="bg-border h-px flex-1" />
          <span className="text-muted-foreground text-xs font-medium">{children}</span>
          <SeparatorPrimitive.Root decorative className="bg-border h-px flex-1" />
        </div>
      );
    }
    return (
      <SeparatorPrimitive.Root
        ref={ref}
        decorative={decorative}
        orientation={orientation}
        className={cn(
          'bg-border shrink-0',
          orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px self-stretch',
          className,
        )}
        {...props}
      />
    );
  },
);
Separator.displayName = 'Separator';
