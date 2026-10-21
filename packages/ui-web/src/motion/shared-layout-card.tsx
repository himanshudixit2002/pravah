'use client';

import { forwardRef, type ReactNode } from 'react';
import { m, type HTMLMotionProps } from 'motion/react';
import { cn } from '../lib/cn';
import { springs } from './presets';

export interface SharedLayoutCardProps extends Omit<HTMLMotionProps<'div'>, 'children'> {
  /** Same id on the list card and the detail hero makes them morph into each other. */
  layoutId: string;
  children: ReactNode;
}

/**
 * A `layoutId` card for list-to-detail continuity. Requires `MotionProvider features="max"`;
 * animates size and position through transforms only.
 */
export const SharedLayoutCard = forwardRef<HTMLDivElement, SharedLayoutCardProps>(
  ({ layoutId, className, children, ...props }, ref) => (
    <m.div
      ref={ref}
      layoutId={layoutId}
      layout="position"
      transition={springs.gentle}
      className={cn(
        'border-border bg-card text-card-foreground rounded-xl border shadow-sm',
        className,
      )}
      {...props}
    >
      {children}
    </m.div>
  ),
);
SharedLayoutCard.displayName = 'SharedLayoutCard';
