import { cn } from '@/lib/cn';
import { Badge } from '@pravah/ui-web/components/badge';
import { Card } from '@pravah/ui-web/components/card';
import { Gift, Timer } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type OfferCardView } from '../model/types';
import { Countdown } from './countdown';

/**
 * A live campaign or offer: title, business, summary and a countdown to its end. Links to the
 * campaign detail page when the business is listed.
 */
export function OfferCard({ offer, showBusiness = true, className }: {
  readonly offer: OfferCardView;
  readonly showBusiness?: boolean;
  readonly className?: string;
}) {
  const t = useTranslations('public.common');
  const title = offer.href ? (
    <Link
      href={offer.href as Route}
      className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
    >
      {offer.title}
    </Link>
  ) : (
    offer.title
  );
  return (
    <Card hoverLift={offer.href !== null} className={cn('relative flex h-full flex-col gap-3 overflow-hidden p-5', className)}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-gradient-to-br from-accent/30 to-primary/10 blur-2xl"
      />
      <div className="flex items-center justify-between gap-2">
        <Badge variant={offer.isLive ? 'accent' : 'secondary'} size="sm">
          <Gift aria-hidden="true" />
          {offer.isLive ? t('liveNow') : t('upcoming')}
        </Badge>
        {offer.endsAt && offer.isLive ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Timer aria-hidden="true" className="size-3.5" />
            <Countdown target={offer.endsAt} />
          </span>
        ) : null}
      </div>
      <h3 className="font-display text-lg leading-snug font-semibold text-foreground">{title}</h3>
      {showBusiness && offer.business ? (
        <p className="text-sm font-medium text-primary">{offer.business.name}</p>
      ) : null}
      {offer.summary ? <p className="line-clamp-3 text-sm text-muted-foreground">{offer.summary}</p> : null}
    </Card>
  );
}
