'use client';

import type { PlanDto, SubscriptionViewDto, UsageSummaryDto } from '@pravah/billing-plans';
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
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { MoneyText } from '@/components/money-text';
import { useActionRunner } from '@/features/company/shared/use-action-runner';
import { formatDate } from '@/i18n/format';
import { cancelSubscription } from '../actions';
import { PlanChangeDialog, type PlanChangeTarget } from './plan-change-dialog';
import { PlanComparison } from './plan-comparison';
import { UsageMeters } from './usage-meters';

const STATUS_VARIANT = {
  trialing: 'info',
  active: 'success',
  past_due: 'destructive',
  cancelled: 'warning',
  expired: 'outline',
} as const;

export interface BillingViewProps {
  readonly orgSlug: string;
  readonly view: SubscriptionViewDto | null;
  readonly usage: UsageSummaryDto;
  readonly plans: readonly PlanDto[];
  readonly canManage: boolean;
  readonly timeZone: string;
  /** `?plan=` from an upgrade prompt: opens the change dialog for that plan once. */
  readonly requestedPlan: string | null;
}

/** Current plan, usage meters and the plan picker with its proration preview. */
export function BillingView({
  orgSlug,
  view,
  usage,
  plans,
  canManage,
  timeZone,
  requestedPlan,
}: BillingViewProps) {
  const t = useTranslations('dashboard.company.billing');
  const locale = useLocale();
  const plansRef = useRef<HTMLElement>(null);
  const { pending, run } = useActionRunner();
  const [cancelOpen, setCancelOpen] = useState(false);
  const currentCode = view?.plan.code ?? usage.effectivePlanCode;
  const requested = plans.find((plan) => plan.code === requestedPlan && plan.code !== currentCode);
  const [target, setTarget] = useState<PlanChangeTarget | null>(
    requested && canManage && view ? { code: requested.code, name: requested.name } : null,
  );
  const date = (value: string) => formatDate(value, { locale, timeZone });
  const cycle = view?.subscription.billingCycle ?? 'month';
  const showPlans = () =>
    plansRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="grid gap-8">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card>
          <CardHeader>
            <CardDescription>{t('current.label')}</CardDescription>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl">{view?.plan.name ?? usage.effectivePlanCode}</CardTitle>
              {view ? (
                <Badge variant={STATUS_VARIANT[view.subscription.status]}>
                  {t(`current.status.${view.subscription.status}`)}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {view ? (
              <>
                <p>
                  <MoneyText
                    value={cycle === 'year' ? view.plan.priceYear : view.plan.priceMonth}
                    emphasis="strong"
                    trimZeroFraction
                  />{' '}
                  <span className="text-muted-foreground">{t(`plans.per.${cycle}`)}</span>
                </p>
                <p className="text-muted-foreground">
                  {t('current.period', {
                    from: date(view.subscription.currentPeriodStart),
                    to: date(view.subscription.currentPeriodEnd),
                  })}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">{t('current.none')}</p>
            )}
          </CardContent>
          {view && canManage && !view.subscription.cancelAtPeriodEnd && BigInt(view.plan.priceMonth.amount) > 0n ? (
            <CardFooter className="justify-between gap-2">
              <Button variant="outline" onClick={showPlans}>
                {t('current.change')}
              </Button>
              <Button variant="ghost" onClick={() => setCancelOpen(true)}>
                {t('current.cancel')}
              </Button>
            </CardFooter>
          ) : null}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('usage.title')}</CardTitle>
            <CardDescription>{t('usage.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <UsageMeters usage={usage} {...(canManage ? { onUpgrade: showPlans } : {})} />
          </CardContent>
        </Card>
      </div>

      <section ref={plansRef} aria-labelledby="billing-plans" className="grid scroll-mt-20 gap-4">
        <div>
          <h2 id="billing-plans" className="font-display text-lg font-semibold">
            {t('plans.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('plans.description')}</p>
        </div>
        <PlanComparison
          plans={plans}
          currentPlanCode={currentCode}
          cycle={cycle}
          canChange={canManage && view !== null}
          onChoose={setTarget}
        />
      </section>

      {view ? (
        <PlanChangeDialog
          orgSlug={orgSlug}
          target={target}
          currentPlanName={view.plan.name}
          subscriptionVersion={view.subscription.version}
          timeZone={timeZone}
          onClose={() => setTarget(null)}
        />
      ) : null}
      {view ? (
        <ConfirmDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          title={t('cancel.title', { plan: view.plan.name })}
          description={t('cancel.description', { date: date(view.subscription.currentPeriodEnd) })}
          confirmLabel={t('cancel.confirm')}
          destructive
          onConfirm={() =>
            run(
              () => cancelSubscription({ orgSlug, expectedVersion: view.subscription.version }),
              { success: t('cancel.done'), onSuccess: () => setCancelOpen(false) },
            )
          }
        />
      ) : null}
      {pending ? <span className="sr-only">{t('working')}</span> : null}
    </div>
  );
}
