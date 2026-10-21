import { forwardRef, type HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const containerVariants = cva('mx-auto w-full px-4 sm:px-6 lg:px-8', {
  variants: {
    size: {
      sm: 'max-w-screen-sm',
      md: 'max-w-screen-md',
      lg: 'max-w-screen-lg',
      xl: 'max-w-screen-xl',
      '2xl': 'max-w-screen-2xl',
      prose: 'max-w-prose',
      full: 'max-w-none',
    },
  },
  defaultVariants: { size: 'xl' },
});

export interface ContainerProps
  extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof containerVariants> {
  as?: 'div' | 'section' | 'main' | 'article' | undefined;
}

/** Centered, padded content width. Gutters are 16px on phones and grow with the viewport. */
export const Container = forwardRef<HTMLDivElement, ContainerProps>(
  ({ className, size, as: Tag = 'div', ...props }, ref) => (
    <Tag ref={ref} className={cn(containerVariants({ size }), className)} {...props} />
  ),
);
Container.displayName = 'Container';
