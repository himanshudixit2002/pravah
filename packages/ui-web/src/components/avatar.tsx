'use client';

import {
  forwardRef,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type HTMLAttributes,
} from 'react';
import { Avatar as AvatarPrimitive } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const avatarVariants = cva(
  'bg-muted relative flex shrink-0 overflow-hidden rounded-full ring-2 ring-background',
  {
    variants: {
      size: {
        xs: 'text-2xs size-6',
        sm: 'size-8 text-xs',
        md: 'size-10 text-sm',
        lg: 'size-12 text-base',
        xl: 'size-16 text-lg',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface AvatarProps
  extends
    ComponentPropsWithoutRef<typeof AvatarPrimitive.Root>,
    VariantProps<typeof avatarVariants> {}

export const Avatar = forwardRef<ComponentRef<typeof AvatarPrimitive.Root>, AvatarProps>(
  ({ className, size, ...props }, ref) => (
    <AvatarPrimitive.Root
      ref={ref}
      className={cn(avatarVariants({ size }), className)}
      {...props}
    />
  ),
);
Avatar.displayName = 'Avatar';

export const AvatarImage = forwardRef<
  ComponentRef<typeof AvatarPrimitive.Image>,
  ComponentPropsWithoutRef<typeof AvatarPrimitive.Image>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Image
    ref={ref}
    className={cn('aspect-square size-full object-cover', className)}
    {...props}
  />
));
AvatarImage.displayName = 'AvatarImage';

export const AvatarFallback = forwardRef<
  ComponentRef<typeof AvatarPrimitive.Fallback>,
  ComponentPropsWithoutRef<typeof AvatarPrimitive.Fallback>
>(({ className, ...props }, ref) => (
  <AvatarPrimitive.Fallback
    ref={ref}
    className={cn(
      'bg-primary/10 text-primary flex size-full items-center justify-center rounded-full font-medium uppercase',
      className,
    )}
    {...props}
  />
));
AvatarFallback.displayName = 'AvatarFallback';

/** "Priya Sharma" -> "PS". */
export function initialsOf(name: string, max = 2): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, max)
    .map((part) => part[0] ?? '')
    .join('');
}

export interface AvatarGroupProps extends HTMLAttributes<HTMLDivElement> {
  /** Items beyond this count collapse into a "+n" bubble. */
  max?: number | undefined;
  size?: AvatarProps['size'];
  overflowLabel?: ((count: number) => string) | undefined;
}

const DEFAULT_OVERFLOW_LABEL = (count: number) => `${count} more`;

export function AvatarGroup({
  max = 4,
  size = 'sm',
  overflowLabel = DEFAULT_OVERFLOW_LABEL,
  className,
  children,
  ...props
}: AvatarGroupProps) {
  const items = Array.isArray(children) ? children : [children];
  const visible = items.slice(0, max);
  const overflow = items.length - visible.length;
  return (
    <div className={cn('flex -space-x-2', className)} {...props}>
      {visible}
      {overflow > 0 ? (
        <Avatar size={size}>
          <AvatarFallback
            aria-label={overflowLabel(overflow)}
            className="bg-muted text-muted-foreground"
          >
            +{overflow}
          </AvatarFallback>
        </Avatar>
      ) : null}
    </div>
  );
}
