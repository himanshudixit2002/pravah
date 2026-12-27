'use client';

import type { PlanDto } from '@pravah/billing-plans';
import { LIMIT_KEYS } from '@pravah/kernel';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { Check, Minus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { MoneyText } from '@/components/money-text';
import { formatNumber } from '@/i18n/format';
import { cn } from '@/lib/cn';
import { comparedFeatures, planColumns, type BillingCycle, type PlanColumn } from '../plan-comparison';

export interface PlanComparisonProps {
  readonly plans: readonly PlanDto[];
  readonly currentPlanCode: string;
  readonly cycle: BillingCycle;
  /** Members without `billing.manage` see the plans but cannot pick one. */
  readonly canChange: boolean;
  readonly onChoose: (plan: Pick<PlanColumn, 'code' | 'name'>) => void;
}

/** Every public plan side by side: price for the current cycle, limits and features. */
export function PlanComparison({
  plans,
  currentPlanCode,
  cycle,
  canChange,
  onChoose,
}: PlanComparisonProps) {
  const t = useTranslations('dashboard.company.billing.plans');
  const tFeatures = useTranslations('dashboard.features');
  const tLimits = useTranslations('dashboard.limits');
  const locale = useLocale();
  const columns = useMemo(
    () => planColumns(plans, currentPlanCode, cycle),
    [plans, currentPlanCode, cycle],
  );
  const features = useMemo(() => comparedFeatures(columns), [columns]);

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {columns.map((column) => (
        <Card
          key={column.code}
          className={cn('flex flex-col', column.relation === 'current' && 'border-primary ring-1 ring-primary')}
        >
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="text-lg">{column.name}</CardTitle>
              {column.relation === 'current' ? <Badge variant="accent">{t('current')}</Badge> : null}
            </div>
            {column.description ? <CardDescription>{column.description}</CardDescription> : null}
            <p className="pt-2">
              <MoneyText value={column.price} emphasis="hero" trimZeroFraction />
              <span className="ml-1 text-sm text-muted-foreground">{t(`per.${cycle}`)}</span>
            </p>
            {column.trialDays > 0 && column.relation === 'upgrade' ? (
              <p className="text-xs text-muted-foreground">{t('trial', { days: column.trialDays })}</p>
            ) : null}
          </CardHeader>
          <CardContent className="grid flex-1 content-start gap-4">
            <ul className="grid gap-1.5 text-sm">
              {LIMIT_KEYS.map((key) => {
                const limit = column.limits[key];
                return (
                  <li key={key} className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{tLimits(key)}</span>
                    <span className="font-medium tabular-nums">
                      {limit === null ? t('unlimited') : formatNumber(limit, { locale })}
                    </span>
                  </li>
                );
              })}
            </ul>
            <ul className="grid gap-1.5 border-t border-border pt-4 text-sm">
              {features.map((feature) => {
                const included = column.features.has(feature);
                return (
                  <li
                    key={feature}
                    className={cn('flex items-start gap-2', !included && 'text-muted-foreground')}
                  >
                    {included ? (
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    ) : (
                      <Minus aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    )}
                    <span>
                      <span className="sr-only">{included ? t('included') : t('notIncluded')} </span>
                      {tFeatures(feature)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
          <CardFooter>
            {column.relation === 'current' ? (
              <Button variant="outline" fullWidth disabled>
                {t('current')}
              </Button>
            ) : (
              <Button
                fullWidth
                variant={column.relation === 'upgrade' ? 'default' : 'outline'}
                disabled={!canChange}
                onClick={() => onChoose({ code: column.code, name: column.name })}
              >
                {column.relation === 'upgrade'
                  ? t('upgrade', { plan: column.name })
                  : t('downgrade', { plan: column.name })}
              </Button>
            )}
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}
