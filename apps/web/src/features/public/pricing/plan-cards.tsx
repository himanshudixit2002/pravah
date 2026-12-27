'use client';

import { cn } from '@/lib/cn';
import { MoneyText } from '@/components/money-text';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { Check } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { type PricingPlan } from '../model/pricing';

type Period = 'monthly' | 'yearly';

/** Where a plan's call to action leads: sign-up with the plan pre-selected for onboarding. */
export function signUpPath(planCode: string): string {
  return `/sign-up?${new URLSearchParams({ plan: planCode }).toString()}`;
}

/**
 * The plan cards with a monthly/yearly switch. Prices come straight from billing-plans (minor
 * units) and render through `Money.format()`; the highlighted plan is the first paid plan with a
 * free trial.
 */
export function PlanCards({
  plans,
  highlights,
}: {
  readonly plans: readonly PricingPlan[];
  /** Up to four translated feature names per plan code, shown on its card. */
  readonly highlights: Readonly<Record<string, readonly string[]>>;
}) {
  const t = useTranslations('public.pricing');
  const [period, setPeriod] = useState<Period>('monthly');
  const bestSaving = Math.max(0, ...plans.map((plan) => plan.yearlySavingPercent ?? 0));
  return (
    <div className="space-y-8">
      <div className="flex justify-center">
        <div role="radiogroup" aria-label={t('billing.label')} className="inline-flex rounded-full border border-border bg-muted p-1">
          {(['monthly', 'yearly'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={period === option}
              onClick={() => setPeriod(option)}
              className={cn(
                'rounded-full px-4 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11',
                period === option ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`billing.${option}`)}
              {option === 'yearly' && bestSaving > 0 ? (
                <span className="ml-2 text-xs font-semibold text-success">{t('billing.save', { percent: bestSaving })}</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      <ul className="grid gap-6 lg:grid-cols-3">
        {plans.map((plan) => {
          const price = period === 'monthly' ? plan.priceMonth : plan.priceYear;
          const cta = plan.isFree ? t('cta.free') : plan.trialDays > 0 ? t('cta.trial') : t('cta.paid', { plan: plan.name });
          return (
            <li key={plan.code}>
              <Card
                className={cn(
                  'relative flex h-full flex-col gap-6 p-6 sm:p-8',
                  plan.highlighted && 'border-primary shadow-glow ring-1 ring-primary',
                )}
              >
                {plan.highlighted ? (
                  <Badge className="absolute -top-3 left-6" size="md">
                    {t('popular')}
                  </Badge>
                ) : null}
                <div className="space-y-2">
                  <h3 className="font-display text-xl font-bold text-foreground">{plan.name}</h3>
                  {plan.description ? <p className="text-sm text-muted-foreground">{plan.description}</p> : null}
                </div>
                <div className="space-y-1">
                  {plan.isFree ? (
                    <p className="font-display text-4xl font-extrabold tracking-tight text-foreground">{t('free')}</p>
                  ) : (
                    <p className="flex items-baseline gap-2">
                      <MoneyText value={price} trimZeroFraction className="font-display text-4xl font-extrabold tracking-tight text-foreground" />
                      <span className="text-sm text-muted-foreground">{period === 'monthly' ? t('perMonth') : t('perYear')}</span>
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {plan.isFree
                      ? t('freeForever')
                      : period === 'yearly' && plan.yearlySavingPercent
                        ? t('yearlySaving', { percent: plan.yearlySavingPercent })
                        : plan.trialDays > 0
                          ? t('trial', { days: plan.trialDays })
                          : ' '}
                  </p>
                </div>
                <ul className="flex-1 space-y-2.5 text-sm">
                  {(highlights[plan.code] ?? []).map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                      <span className="text-foreground">{feature}</span>
                    </li>
                  ))}
                </ul>
                <Button asChild size="lg" variant={plan.highlighted ? 'default' : 'outline'} fullWidth>
                  <Link href={signUpPath(plan.code) as Route}>{cta}</Link>
                </Button>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
