import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

type Cols = 1 | 2 | 3 | 4 | 5 | 6 | 12;

const COLS: Record<Cols, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
  12: 'grid-cols-12',
};
const SM_COLS: Record<Cols, string> = {
  1: 'sm:grid-cols-1',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5',
  6: 'sm:grid-cols-6',
  12: 'sm:grid-cols-12',
};
const MD_COLS: Record<Cols, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
  5: 'md:grid-cols-5',
  6: 'md:grid-cols-6',
  12: 'md:grid-cols-12',
};
const LG_COLS: Record<Cols, string> = {
  1: 'lg:grid-cols-1',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
  12: 'lg:grid-cols-12',
};
const XL_COLS: Record<Cols, string> = {
  1: 'xl:grid-cols-1',
  2: 'xl:grid-cols-2',
  3: 'xl:grid-cols-3',
  4: 'xl:grid-cols-4',
  5: 'xl:grid-cols-5',
  6: 'xl:grid-cols-6',
  12: 'xl:grid-cols-12',
};
const GAPS = {
  none: 'gap-0',
  xs: 'gap-2',
  sm: 'gap-3',
  md: 'gap-4',
  lg: 'gap-6',
  xl: 'gap-8',
} as const;

export interface GridProps extends HTMLAttributes<HTMLDivElement> {
  /** Columns per breakpoint: `{ base: 1, sm: 2, lg: 4 }`. */
  cols?: { base?: Cols; sm?: Cols; md?: Cols; lg?: Cols; xl?: Cols } | Cols | undefined;
  gap?: keyof typeof GAPS | undefined;
  /** Auto-fit columns with a minimum width in px; overrides `cols`. */
  minColumnWidth?: number | undefined;
}

/** Responsive grid helper. Static class maps keep Tailwind's scanner happy. */
export const Grid = forwardRef<HTMLDivElement, GridProps>(
  (
    { cols = { base: 1, sm: 2, lg: 3 }, gap = 'md', minColumnWidth, className, style, ...props },
    ref,
  ) => {
    const map = typeof cols === 'number' ? { base: cols } : cols;
    return (
      <div
        ref={ref}
        className={cn(
          'grid',
          GAPS[gap],
          !minColumnWidth && map.base && COLS[map.base],
          !minColumnWidth && map.sm && SM_COLS[map.sm],
          !minColumnWidth && map.md && MD_COLS[map.md],
          !minColumnWidth && map.lg && LG_COLS[map.lg],
          !minColumnWidth && map.xl && XL_COLS[map.xl],
          className,
        )}
        style={
          minColumnWidth
            ? {
                gridTemplateColumns: `repeat(auto-fit, minmax(min(${minColumnWidth}px, 100%), 1fr))`,
                ...style,
              }
            : style
        }
        {...props}
      />
    );
  },
);
Grid.displayName = 'Grid';

export interface StackProps extends HTMLAttributes<HTMLDivElement> {
  direction?: 'column' | 'row' | undefined;
  gap?: keyof typeof GAPS | undefined;
  align?: 'start' | 'center' | 'end' | 'stretch' | 'baseline' | undefined;
  justify?: 'start' | 'center' | 'end' | 'between' | undefined;
  wrap?: boolean | undefined;
  /** Switch from column to row at this breakpoint. */
  responsive?: 'sm' | 'md' | 'lg' | undefined;
}

const ALIGN = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
  baseline: 'items-baseline',
} as const;
const JUSTIFY = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
} as const;
const RESPONSIVE_ROW = { sm: 'sm:flex-row', md: 'md:flex-row', lg: 'lg:flex-row' } as const;

/** Flex stack: vertical by default, `direction="row"` for inline groups. */
export const Stack = forwardRef<HTMLDivElement, StackProps>(
  (
    { direction = 'column', gap = 'md', align, justify, wrap, responsive, className, ...props },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        'flex',
        direction === 'column' ? 'flex-col' : 'flex-row',
        responsive && RESPONSIVE_ROW[responsive],
        GAPS[gap],
        align && ALIGN[align],
        justify && JUSTIFY[justify],
        wrap && 'flex-wrap',
        className,
      )}
      {...props}
    />
  ),
);
Stack.displayName = 'Stack';
