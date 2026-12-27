'use client';

import type { ProductStatus } from '@pravah/catalog';
import { Badge } from '@pravah/ui-web/components/badge';
import { Star, Store } from 'lucide-react';
import { useTranslations } from 'next-intl';

const STATUS_VARIANT = {
  active: 'success',
  draft: 'secondary',
  archived: 'outline',
} as const satisfies Record<ProductStatus, 'success' | 'secondary' | 'outline'>;

export function ProductStatusBadge({ status }: { readonly status: ProductStatus }) {
  const t = useTranslations('dashboard.catalog.status');
  return (
    <Badge variant={STATUS_VARIANT[status]} size="sm">
      {t(status)}
    </Badge>
  );
}

/** Published and featured flags, or nothing for products that stay off the marketplace. */
export function MarketplaceBadges({
  isPublished,
  isFeatured,
}: {
  readonly isPublished: boolean;
  readonly isFeatured: boolean;
}) {
  const t = useTranslations('dashboard.catalog.marketplace');
  if (!isPublished) return <span className="text-xs text-muted-foreground">{t('off')}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="info" size="sm" className="gap-1">
        <Store aria-hidden="true" className="size-3" />
        {t('published')}
      </Badge>
      {isFeatured ? (
        <Badge variant="accent" size="sm" className="gap-1">
          <Star aria-hidden="true" className="size-3" />
          {t('featured')}
        </Badge>
      ) : null}
    </span>
  );
}
