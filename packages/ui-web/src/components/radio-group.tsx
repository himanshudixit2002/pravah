'use client';

import {
  forwardRef,
  useId,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { cn } from '../lib/cn';

export interface RadioGroupProps extends ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root> {
  invalid?: boolean | undefined;
}

export const RadioGroup = forwardRef<
  ComponentRef<typeof RadioGroupPrimitive.Root>,
  RadioGroupProps
>(({ className, invalid, orientation = 'vertical', ...props }, ref) => (
  <RadioGroupPrimitive.Root
    ref={ref}
    orientation={orientation}
    className={cn(
      'grid gap-1',
      orientation === 'horizontal' && 'auto-cols-max grid-flow-col gap-4',
      className,
    )}
    aria-invalid={invalid ? true : props['aria-invalid']}
    {...props}
  />
));
RadioGroup.displayName = 'RadioGroup';

export interface RadioGroupItemProps extends ComponentPropsWithoutRef<
  typeof RadioGroupPrimitive.Item
> {
  label?: ReactNode;
  description?: ReactNode;
}

export const RadioGroupItem = forwardRef<
  ComponentRef<typeof RadioGroupPrimitive.Item>,
  RadioGroupItemProps
>(({ className, label, description, id, ...props }, ref) => {
  const generatedId = useId();
  const itemId = id ?? generatedId;
  const radio = (
    <RadioGroupPrimitive.Item
      ref={ref}
      id={itemId}
      className={cn(
        'peer border-input aspect-square size-5 shrink-0 rounded-full border bg-background shadow-xs',
        'duration-fast ease-standard transition-[border-color,box-shadow,transform]',
        'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        'hover:border-ring/60 active:scale-95 motion-reduce:active:scale-100',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'data-[state=checked]:border-primary',
        'dark:bg-card',
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator className="flex items-center justify-center">
        <span className="bg-primary motion-safe:animate-pop-in size-2.5 rounded-full" />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
  if (!label) return radio;
  return (
    <div className="flex min-h-11 items-start gap-3 py-2">
      <div className="flex h-5 items-center">{radio}</div>
      <label
        htmlFor={itemId}
        className="grid cursor-pointer gap-0.5 select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
      >
        <span className="text-sm leading-5 font-medium text-foreground">{label}</span>
        {description ? <span className="text-muted-foreground text-sm">{description}</span> : null}
      </label>
    </div>
  );
});
RadioGroupItem.displayName = 'RadioGroupItem';

/** Card-style radio for choices with a description and optional icon (plan pickers, payment methods). */
export const RadioCard = forwardRef<
  ComponentRef<typeof RadioGroupPrimitive.Item>,
  ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item> & {
    title: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
  }
>(({ className, title, description, icon, ...props }, ref) => (
  <RadioGroupPrimitive.Item
    ref={ref}
    className={cn(
      'group/radio-card border-border bg-card flex min-h-11 w-full items-start gap-3 rounded-lg border p-4 text-left shadow-xs',
      'duration-fast ease-standard transition-[border-color,box-shadow,transform]',
      'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      'hover:border-ring/60 data-[state=checked]:border-primary data-[state=checked]:shadow-glow',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  >
    {icon ? (
      <span className="text-muted-foreground group-data-[state=checked]/radio-card:text-primary mt-0.5 [&_svg]:size-5">
        {icon}
      </span>
    ) : null}
    <span className="grid flex-1 gap-0.5">
      <span className="text-sm font-medium text-foreground">{title}</span>
      {description ? <span className="text-muted-foreground text-sm">{description}</span> : null}
    </span>
    <span className="border-input group-data-[state=checked]/radio-card:border-primary mt-0.5 flex size-5 items-center justify-center rounded-full border">
      <RadioGroupPrimitive.Indicator>
        <span className="bg-primary motion-safe:animate-pop-in block size-2.5 rounded-full" />
      </RadioGroupPrimitive.Indicator>
    </span>
  </RadioGroupPrimitive.Item>
));
RadioCard.displayName = 'RadioCard';
