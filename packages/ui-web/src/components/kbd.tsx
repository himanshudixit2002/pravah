import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { shortcutKeys } from '../lib/keyboard';

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  /** A "mod+k" style shortcut rendered as platform glyphs. Children override it. */
  shortcut?: string | undefined;
}

/** Keyboard key cap. Pass `shortcut="mod+k"` to render ⌘ K / Ctrl K automatically. */
export const Kbd = forwardRef<HTMLElement, KbdProps>(
  ({ className, shortcut, children, ...props }, ref) => {
    const keys = children === undefined && shortcut ? shortcutKeys(shortcut) : null;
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
