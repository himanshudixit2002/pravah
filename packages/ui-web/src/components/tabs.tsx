'use client';

import { forwardRef, type ComponentPropsWithoutRef, type ComponentRef } from 'react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

export const Tabs = TabsPrimitive.Root;

const tabsListVariants = cva('group/list text-muted-foreground inline-flex items-center', {
  variants: {
    variant: {
      pill: 'bg-muted h-10 gap-1 rounded-lg p-1',
      underline: 'border-border h-10 gap-4 border-b',
      segment: 'border-border h-10 gap-0 rounded-md border bg-background p-0.5',
    },
    fullWidth: { true: 'flex w-full' },
  },
  defaultVariants: { variant: 'pill' },
});

export interface TabsListProps
  extends
    ComponentPropsWithoutRef<typeof TabsPrimitive.List>,
    VariantProps<typeof tabsListVariants> {}

export const TabsList = forwardRef<ComponentRef<typeof TabsPrimitive.List>, TabsListProps>(
  ({ className, variant, fullWidth, ...props }, ref) => (
    <TabsPrimitive.List
      ref={ref}
      data-variant={variant ?? 'pill'}
      className={cn(tabsListVariants({ variant, fullWidth }), className)}
      {...props}
    />
  ),
);
TabsList.displayName = 'TabsList';

export const TabsTrigger = forwardRef<
  ComponentRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'group/tab relative inline-flex h-full min-w-0 flex-1 items-center justify-center gap-2 px-3 text-sm font-medium whitespace-nowrap',
      'duration-fast ease-standard transition-[color,background-color,box-shadow]',
      'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      'disabled:pointer-events-none disabled:opacity-50',
      'hover:text-foreground',
      '[&_svg]:size-4 [&_svg]:shrink-0',
      // pill
      'group-data-[variant=pill]/list:data-[state=active]:bg-card group-data-[variant=pill]/list:rounded-md group-data-[variant=pill]/list:data-[state=active]:text-foreground group-data-[variant=pill]/list:data-[state=active]:shadow-sm',
      // underline
      'group-data-[variant=underline]/list:after:bg-primary group-data-[variant=underline]/list:after:duration-base group-data-[variant=underline]/list:after:ease-emphasized group-data-[variant=underline]/list:flex-none group-data-[variant=underline]/list:px-1 group-data-[variant=underline]/list:after:absolute group-data-[variant=underline]/list:after:inset-x-0 group-data-[variant=underline]/list:after:-bottom-px group-data-[variant=underline]/list:after:h-0.5 group-data-[variant=underline]/list:after:origin-left group-data-[variant=underline]/list:after:scale-x-0 group-data-[variant=underline]/list:after:transition-transform group-data-[variant=underline]/list:data-[state=active]:text-foreground group-data-[variant=underline]/list:data-[state=active]:after:scale-x-100',
      // segment
      'group-data-[variant=segment]/list:data-[state=active]:bg-primary group-data-[variant=segment]/list:data-[state=active]:text-primary-foreground group-data-[variant=segment]/list:rounded-sm',
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = 'TabsTrigger';

export const TabsContent = forwardRef<
  ComponentRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      'focus-visible:ring-ring mt-4 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      'motion-safe:data-[state=active]:animate-fade-in',
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = 'TabsContent';
