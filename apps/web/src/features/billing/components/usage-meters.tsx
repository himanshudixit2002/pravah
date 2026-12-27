'use client';

import type { UsageSummaryDto } from '@pravah/billing-plans';
import { Button } from '@pravah/ui-web/components/button';
import { Progress } from '@pravah/ui-web/components/progress';
import { Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { formatNumber } from '@/i18n/format';
import { meterTone, needsUpgrade } from '../plan-comparison';

/**
 * One meter per plan limit: used against the limit, amber from 80 % and red at the limit, where
 * the upgrade button appears (never a dead end).
 */
export function UsageMeters({
  usage,
  onUpgrade,
}: {
  readonly usage: UsageSummaryDto;
  /** Scrolls to (or opens) the plan comparison. */
  readonly onUpgrade?: () => void;
}) {
  const t = useTranslations('dashboard.company.billing.usage');
  const tLimits = useTranslations('dashboard.limits');
  const locale = useLocale();
  const number = (value: number) => formatNumber(value, { locale });
  return (
    <ul className="grid gap-5 sm:grid-cols-2">
      {usage.meters.map((meter) => {
        const label = tLimits(meter.key);
        const tone = meterTone(meter);
        return (
          <li key={meter.key} className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground tabular-nums">
                {meter.limit === null
                  ? t('unlimited', { used: number(meter.used) })
                  : t('usedOf', { used: number(meter.used), limit: number(meter.limit) })}
              </span>
            </div>
            <Progress
              value={meter.limit === null ? 0 : Math.min(meter.used, meter.limit)}
              max={meter.limit ?? 1}
              tone={tone}
              size="sm"
              aria-label={label}
            />
            {needsUpgrade(meter) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={tone === 'destructive' ? 'text-destructive' : 'text-muted-foreground'}>
                  {meter.exhausted ? t('reached') : t('almost', { remaining: number(meter.remaining ?? 0) })}
                </span>
                {onUpgrade ? (
                  <Button variant="link" size="sm" className="h-auto px-0" leadingIcon={<Sparkles />} onClick={onUpgrade}>
                    {t('upgrade')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
