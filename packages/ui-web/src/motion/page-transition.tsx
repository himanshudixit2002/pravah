'use client';

import type { ReactNode } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { fadeIn, rise } from './presets';

export interface PageTransitionProps {
  children: ReactNode;
  /** Changes trigger the exit/enter sequence; usually the pathname. */
  routeKey: string;
  className?: string | undefined;
  /** `wait` plays exit before enter; `sync` cross-fades. */
  mode?: 'wait' | 'sync' | 'popLayout' | undefined;
}

/** Wraps route content so navigations fade and rise instead of popping. */
export function PageTransition({
  children,
  routeKey,
  className,
  mode = 'wait',
}: PageTransitionProps) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence mode={mode} initial={false}>
      <m.div
        key={routeKey}
        variants={reduced ? fadeIn : rise}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={className}
      >
        {children}
      </m.div>
    </AnimatePresence>
  );
}
