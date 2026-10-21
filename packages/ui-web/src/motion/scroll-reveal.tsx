'use client';

import { forwardRef, useRef, type HTMLAttributes, type ReactNode } from 'react';
import { m, useInView, useReducedMotion, type Variants } from 'motion/react';
import { fadeIn, rise, staggerContainer } from './presets';

export interface ScrollRevealProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  children: ReactNode;
  /** Fraction of the element that must be visible. */
  amount?: number | 'some' | 'all' | undefined;
  once?: boolean | undefined;
  variants?: Variants | undefined;
  /** Seconds of delay before the reveal. */
  delay?: number | undefined;
  /** Stagger direct children that are `m.*` elements using `staggerItem`. */
  stagger?: boolean | undefined;
}

/** Reveals content when it scrolls into view (transform + opacity only, reduced-motion aware). */
export const ScrollReveal = forwardRef<HTMLDivElement, ScrollRevealProps>(
  (
    { children, amount = 0.2, once = true, variants, delay = 0, stagger, className, ...props },
    forwardedRef,
  ) => {
    const localRef = useRef<HTMLDivElement>(null);
    const inView = useInView(localRef, { amount, once });
    const reduced = useReducedMotion();
    const resolvedVariants =
      variants ?? (stagger ? staggerContainer('base', delay) : reduced ? fadeIn : rise);
    const setRefs = (node: HTMLDivElement | null) => {
      localRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };
    return (
      <m.div
        ref={setRefs}
        initial="hidden"
        animate={inView ? 'visible' : 'hidden'}
        variants={resolvedVariants}
        {...(delay && !stagger ? { transition: { delay } } : {})}
        className={className}
        {...(props as object)}
      >
        {children}
      </m.div>
    );
  },
);
ScrollReveal.displayName = 'ScrollReveal';
