import { cn } from '@/lib/cn';

/**
 * The Pravah mark: a flowing wave in the brand gradient (teal to saffron). Decorative; the
 * accessible name comes from the link that wraps it.
 */
export function BrandMark({ className }: { readonly className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={cn('size-8 shrink-0', className)}
    >
      <defs>
        <linearGradient id="pravah-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f786b" />
          <stop offset="0.45" stopColor="#2a9684" />
          <stop offset="1" stopColor="#fd7f10" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#pravah-mark)" />
      <path
        d="M7 19.5c3-4.5 6-4.5 9 0s6 4.5 9 0M7 13.5c3-4.5 6-4.5 9 0s6 4.5 9 0"
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLockup({
  name,
  className,
}: {
  readonly name: string;
  readonly className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <BrandMark />
      <span className="font-display text-lg font-bold tracking-tight text-foreground">{name}</span>
    </span>
  );
}
