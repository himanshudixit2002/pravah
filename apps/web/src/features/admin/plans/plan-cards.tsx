import { type PlanDto } from '@pravah/billing-plans';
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
import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { MoneyText } from '@/components/money-text';
import { formatNumber } from '@/i18n/format';
import { fullLimits } from '../model/plan-form';
import { adminPaths } from '../shared/paths';

/** Every plan at a glance: prices, trial, limits, feature count, visibility and version. */
export function PlanCards({ plans }: { readonly plans: readonly PlanDto[] }) {
  const t = useTranslations('admin.plans');
  const tLimits = useTranslations('dashboard.limits');
  const tCommon = useTranslations('admin.common');
  const tActions = useTranslations('common.actions');
  const locale = useLocale();
  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {plans.map((plan) => {
        const limits = fullLimits(plan.limits);
        return (
          <li key={plan.code}>
            <Card className="flex h-full flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-lg">{plan.name}</CardTitle>
                  <Badge variant={plan.isPublic ? 'success' : 'secondary'} size="sm">
                    {plan.isPublic ? t('public') : t('hidden')}
                  </Badge>
                </div>
                <CardDescription className="font-mono text-xs">{plan.code}</CardDescription>
                <p className="pt-2">
                  <MoneyText value={plan.priceMonth} emphasis="strong" trimZeroFraction />{' '}
                  <span className="text-sm text-muted-foreground">{t('perMonth')}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  <MoneyText value={plan.priceYear} trimZeroFraction /> {t('perYear')}
                </p>
              </CardHeader>
              <CardContent className="grid flex-1 content-start gap-3 text-sm">
                <p className="text-muted-foreground">{t('trial', { days: plan.trialDays })}</p>
                <ul className="grid gap-1">
                  {LIMIT_KEYS.map((key) => (
                    <li key={key} className="flex justify-between gap-3">
                      <span className="text-muted-foreground">{tLimits(key)}</span>
                      <span className="tabular-nums">
                        {limits[key] === null
                          ? tCommon('unlimited')
                          : formatNumber(limits[key] ?? 0, { locale })}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground">
                  {t('featureCount', { count: plan.features.length })}
                </p>
              </CardContent>
              <CardFooter className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t('version', { version: plan.version })}
                </span>
                <Button asChild variant="outline" size="sm" leadingIcon={<Pencil />}>
                  <Link href={adminPaths.plan(plan.code)} aria-label={t('edit', { plan: plan.name })}>
                    {tActions('edit')}
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
