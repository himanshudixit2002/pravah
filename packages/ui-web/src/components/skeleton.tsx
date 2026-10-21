import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Rounded like text, a block, or an avatar. */
  shape?: 'text' | 'block' | 'circle' | undefined;
}

/** Shimmering placeholder. Match its size to the content it stands in for to avoid layout shift. */
export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, shape = 'block', ...props }, ref) => (
    <div
      ref={ref}
      aria-hidden="true"
      className={cn(
        'shimmer bg-muted motion-reduce:animate-none',
        shape === 'text' && 'h-4 rounded-sm',
        shape === 'block' && 'rounded-md',
        shape === 'circle' && 'rounded-full',
        className,
      )}
      {...props}
    />
  ),
);
Skeleton.displayName = 'Skeleton';

export interface SkeletonTextProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number | undefined;
}

/** A paragraph of shimmering lines; the last line is shorter so it reads as text. */
export function SkeletonText({ lines = 3, className, ...props }: SkeletonTextProps) {
  return (
    <div className={cn('space-y-2', className)} aria-hidden="true" {...props}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton
          key={index}
          shape="text"
          className={cn(index === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')}
        />
      ))}
    </div>
  );
}
