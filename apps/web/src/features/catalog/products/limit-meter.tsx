import { Progress } from '@pravah/ui-web/components/progress';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { formatNumber } from '@/i18n/format';
import { catalogRoutes } from '../routes';
import type { ProductsUsage } from '../server/load';

/** From this share of the limit the meter turns amber and offers an upgrade. */
const WARN_PERCENT = 80;

/**
 * The plan's product limit (Starter: 50): how many are used, a warning before it runs out and an
 * upgrade link the moment it does. Unlimited plans show nothing.
 */
export async function ProductLimitMeter({
  orgSlug,
  usage,
}: {
  readonly orgSlug: string;
  readonly usage: ProductsUsage | null;
}) {
  if (usage === null || usage.limit === null) return null;
  const [t, locale] = await Promise.all([getTranslations('dashboard.catalog.limit'), getLocale()]);
  const percent = usage.percentUsed ?? 0;
  const tone = usage.exhausted ? 'destructive' : percent >= WARN_PERCENT ? 'warning' : 'primary';
  return (
    <div className="flex w-full flex-col gap-2 rounded-xl border border-border bg-card p-4 sm:max-w-sm">
      <Progress
        value={Math.min(usage.used, usage.limit)}
        max={usage.limit}
        tone={tone}
        size="sm"
        label={t('label')}
        aria-valuetext={t('used', {
          used: formatNumber(usage.used, { locale }),
          limit: formatNumber(usage.limit, { locale }),
        })}
      />
      <p className="text-xs text-muted-foreground">
        {t('used', {
          used: formatNumber(usage.used, { locale }),
          limit: formatNumber(usage.limit, { locale }),
        })}
        {usage.exhausted || percent >= WARN_PERCENT ? (
          <>
            {' · '}
            <Link href={catalogRoutes.billing(orgSlug)} className="font-medium text-primary underline-offset-2 hover:underline">
              {usage.exhausted ? t('reached') : t('upgrade')}
            </Link>
          </>
        ) : null}
      </p>
    </div>
  );
}
