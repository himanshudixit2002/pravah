import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges Tailwind classes with conflict resolution (last wins); identical to ui-web's `cn`. Kept
 * here because ui-web publishes components by subpath (`@pravah/ui-web/components/*`) but not its
 * `lib` helpers, and its barrel cannot be evaluated in Server Components (see README "ui-web").
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
