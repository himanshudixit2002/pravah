'use client';

import { forwardRef, useSyncExternalStore, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { isApplePlatform, shortcutKeys } from '../lib/keyboard';

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  /** A "mod+k" style shortcut rendered as platform glyphs. Children override it. */
  shortcut?: string | undefined;
}

const subscribe = () => () => undefined;
const serverSnapshot = () => false;

/**
 * `true` on Apple devices. The server and the hydrating render both see `false` (Ctrl/Alt caps),
 * then the client swaps in ⌘/⌥ without a hydration mismatch.
 */
function useApplePlatform(): boolean {
  return useSyncExternalStore(subscribe, isApplePlatform, serverSnapshot);
}

/** Keyboard key cap. Pass `shortcut="mod+k"` to render ⌘ K / Ctrl K automatically. */
export const Kbd = forwardRef<HTMLElement, KbdProps>(
  ({ className, shortcut, children, ...props }, ref) => {
    const apple = useApplePlatform();
    const keys = children === undefined && shortcut ? shortcutKeys(shortcut, apple) : null;
    return (
      <kbd
        ref={ref}
        className={cn(
          'border-border bg-muted inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-sm border px-1.5',
          'text-2xs text-muted-foreground font-mono font-medium shadow-xs',
          className,
        )}
        {...props}
      >
        {keys ? keys.map((key, index) => <span key={`${key}-${index}`}>{key}</span>) : children}
      </kbd>
    );
  },
);
Kbd.displayName = 'Kbd';
