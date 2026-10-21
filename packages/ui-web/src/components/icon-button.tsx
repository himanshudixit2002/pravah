'use client';

import { forwardRef } from 'react';
import { Button, type ButtonProps } from './button';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

export interface IconButtonProps extends Omit<
  ButtonProps,
  'size' | 'leadingIcon' | 'trailingIcon'
> {
  /** Required accessible name; shown as a tooltip unless `tooltip={false}`. */
  label: string;
  size?: 'sm' | 'md' | 'lg' | undefined;
  tooltip?: boolean | undefined;
}

const SIZE_MAP = { sm: 'icon-sm', md: 'icon', lg: 'icon-lg' } as const;

/** A square button whose only content is an icon. The label is always announced. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, size = 'md', tooltip = true, variant = 'ghost', children, ...props }, ref) => {
    const button = (
      <Button ref={ref} size={SIZE_MAP[size]} variant={variant} aria-label={label} {...props}>
        {children}
      </Button>
    );
    if (!tooltip) return button;
    return (
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  },
);
IconButton.displayName = 'IconButton';
