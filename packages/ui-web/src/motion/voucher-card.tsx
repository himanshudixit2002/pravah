'use client';

import { forwardRef, useId, useState, type HTMLAttributes, type ReactNode } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { springs } from './presets';

const voucherVariants = cva(
  'relative isolate overflow-hidden rounded-2xl border p-5 text-stone-950 shadow-lg',
  {
    variants: {
      tier: {
        bronze:
          'border-saffron-700/40 from-saffron-200 via-saffron-300 to-saffron-500 bg-linear-to-br',
        silver: 'border-stone-400/50 bg-linear-to-br from-stone-100 via-stone-200 to-stone-400',
        gold: 'via-saffron-300 border-amber-600/40 bg-linear-to-br from-amber-100 to-amber-500',
      },
    },
    defaultVariants: { tier: 'gold' },
  },
);

export type VoucherStatus = 'active' | 'claimed' | 'redeemed' | 'expired' | 'locked';

export interface VoucherCardLabels {
  flipToBack: string;
  flipToFront: string;
  status: Record<VoucherStatus, string>;
  expires: string;
}

const DEFAULT_LABELS: VoucherCardLabels = {
  flipToBack: 'Show voucher details',
  flipToFront: 'Show voucher front',
  status: {
    active: 'Active',
    claimed: 'Claimed',
    redeemed: 'Redeemed',
    expired: 'Expired',
    locked: 'Locked',
  },
  expires: 'Expires',
};

export interface VoucherCardProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'title'>, VariantProps<typeof voucherVariants> {
  /** Headline offer, e.g. "₹200 off". */
  title: ReactNode;
  /** Business or campaign name. */
  issuer: ReactNode;
  /** Short terms line on the front. */
  subtitle?: ReactNode;
  /** The code shown on the back. */
  code?: string | undefined;
  status?: VoucherStatus | undefined;
  /** Rendered as the expiry countdown slot (use `CountdownTimer`) on the front. */
  expiry?: ReactNode;
  /** QR slot on the back (use `QrCodeImage`). */
  qr?: ReactNode;
  /** Extra back-face content (terms, redemption steps). */
  back?: ReactNode;
  flipped?: boolean | undefined;
  defaultFlipped?: boolean | undefined;
  onFlippedChange?: ((flipped: boolean) => void) | undefined;
  labels?: Partial<VoucherCardLabels> | undefined;
}

const STATUS_RIBBON: Record<VoucherStatus, string> = {
  active: 'bg-success text-success-foreground',
  claimed: 'bg-info text-info-foreground',
  redeemed: 'bg-stone-800 text-stone-0',
  expired: 'bg-destructive text-destructive-foreground',
  locked: 'bg-stone-600 text-stone-0',
};

/**
 * Signature voucher: 3D flip on click or keyboard (the whole card is a button with `aria-pressed`),
 * a shine sweep on hover, a status ribbon, expiry countdown and QR slots. Transform/opacity only.
 */
export const VoucherCard = forwardRef<HTMLDivElement, VoucherCardProps>(
  (
    {
      title,
      issuer,
      subtitle,
      code,
      status = 'active',
      expiry,
      qr,
      back,
      tier,
      flipped,
      defaultFlipped = false,
      onFlippedChange,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const reduced = useReducedMotion() ?? false;
    const [internal, setInternal] = useState(defaultFlipped);
    const isFlipped = flipped ?? internal;
    const frontId = useId();
    const backId = useId();
    const toggle = () => {
      const next = !isFlipped;
      if (flipped === undefined) setInternal(next);
      onFlippedChange?.(next);
    };
    const faded = status === 'expired' || status === 'redeemed' || status === 'locked';

    return (
      <div
        ref={ref}
        className={cn('perspective-card group/voucher w-full max-w-sm', className)}
        {...props}
      >
        <m.div
          className="preserve-3d relative aspect-[1.6/1] w-full"
          initial={false}
          animate={reduced ? { rotateY: 0 } : { rotateY: isFlipped ? 180 : 0 }}
          transition={springs.gentle}
          data-flipped={isFlipped ? '' : undefined}
        >
          {/* Front */}
          <div
            id={frontId}
            aria-hidden={isFlipped}
            inert={isFlipped}
            className={cn(
              'absolute inset-0 backface-hidden',
              reduced && isFlipped && 'hidden',
              voucherVariants({ tier }),
              faded && 'saturate-50',
            )}
          >
            <Shine />
            <Ribbon label={labels.status[status]} className={STATUS_RIBBON[status]} />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div>
                <p className="text-xs font-semibold tracking-wider uppercase opacity-70">
                  {issuer}
                </p>
                <p className="font-display mt-1 text-3xl leading-tight font-extrabold tracking-tight">
                  {title}
                </p>
                {subtitle ? <p className="mt-1 text-sm opacity-80">{subtitle}</p> : null}
              </div>
              <div className="flex items-end justify-between gap-3">
                {expiry ? (
                  <div>
                    <p className="text-2xs font-medium tracking-wide uppercase opacity-70">
                      {labels.expires}
                    </p>
                    <div className="mt-0.5 text-sm font-semibold">{expiry}</div>
                  </div>
                ) : (
                  <span />
                )}
                <Perforation />
              </div>
            </div>
          </div>
          {/* Back */}
          <div
            id={backId}
            aria-hidden={!isFlipped}
            inert={!isFlipped}
            style={{ transform: reduced ? undefined : 'rotateY(180deg)' }}
            className={cn(
              'absolute inset-0 backface-hidden',
              reduced && !isFlipped && 'hidden',
              voucherVariants({ tier }),
              'bg-card text-card-foreground from-card via-card to-muted',
            )}
          >
            <div className="relative z-10 flex h-full items-center gap-4">
              {qr ? <div className="shrink-0">{qr}</div> : null}
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                  {issuer}
                </p>
                {code ? (
                  <p className="font-mono text-xl font-bold tracking-[0.2em] text-foreground">
                    {code}
                  </p>
                ) : null}
                {back ? <div className="text-muted-foreground text-xs">{back}</div> : null}
              </div>
            </div>
          </div>
        </m.div>
        <button
          type="button"
          onClick={toggle}
          aria-pressed={isFlipped}
          aria-controls={isFlipped ? backId : frontId}
          className={cn(
            'text-muted-foreground mt-3 inline-flex h-9 min-h-9 items-center justify-center rounded-md px-3 text-xs font-medium',
            'duration-fast hover:bg-muted transition-colors hover:text-foreground',
            'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          )}
        >
          {isFlipped ? labels.flipToFront : labels.flipToBack}
        </button>
      </div>
    );
  },
);
VoucherCard.displayName = 'VoucherCard';

function Shine() {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'via-stone-0/60 pointer-events-none absolute inset-y-0 -left-1/2 z-20 w-1/2 -skew-x-12 bg-linear-to-r from-transparent to-transparent opacity-0',
        'duration-slow ease-emphasized transition-[transform,opacity]',
        'group-hover/voucher:translate-x-[400%] group-hover/voucher:opacity-100 motion-reduce:hidden',
      )}
    />
  );
}

function Ribbon({ label, className }: { label: string; className: string }) {
  return (
    <span
      className={cn(
        'text-2xs absolute top-4 -right-10 z-20 w-36 rotate-45 py-1 text-center font-bold tracking-widest uppercase shadow-sm',
        className,
      )}
    >
      {label}
    </span>
  );
}

function Perforation() {
  return (
    <span aria-hidden="true" className="flex items-center gap-1 opacity-40">
      {Array.from({ length: 6 }, (_, index) => (
        <span key={index} className="size-1.5 rounded-full bg-current" />
      ))}
    </span>
  );
}
