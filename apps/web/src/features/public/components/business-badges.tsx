import { Badge } from '@pravah/ui-web/components/badge';
import { BadgeCheck, Clock, Gift } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** Small status chips shared by business cards, the storefront header and search hits. */
export function VerifiedBadge({ size = 'sm' }: { readonly size?: 'sm' | 'md' }) {
  const t = useTranslations('public.common');
  return (
    <Badge variant="info" size={size} title={t('verifiedLabel')}>
      <BadgeCheck aria-hidden="true" />
      {t('verified')}
    </Badge>
  );
}

export function OpenNowBadge({ open, size = 'sm' }: { readonly open: boolean; readonly size?: 'sm' | 'md' }) {
  const t = useTranslations('public.common');
  return (
    <Badge variant={open ? 'success' : 'secondary'} size={size}>
      <Clock aria-hidden="true" />
      {open ? t('openNow') : t('closedNow')}
    </Badge>
  );
}

export function OffersBadge({ size = 'sm' }: { readonly size?: 'sm' | 'md' }) {
  const t = useTranslations('public.common');
  return (
    <Badge variant="accent" size={size}>
      <Gift aria-hidden="true" />
      {t('liveOffers')}
    </Badge>
  );
}
