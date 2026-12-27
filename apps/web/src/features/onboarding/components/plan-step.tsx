'use client';

import { type PlanDto } from '@pravah/billing-plans';
import { Money } from '@pravah/kernel';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@pravah/ui-web/components/collapsible';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { Switch } from '@pravah/ui-web/components/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { Check, ChevronDown, Minus, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { type Messages } from '@/i18n/messages';
import {
  RECOMMENDED_PLAN_CODE,
  canTrial,
  comparisonRows,
  featureMessageKey,
  isFree,
  sortPlans,
  trialOffer,
} from '../lib/plans';
import { type PlanStepValues } from '../schemas';
import { StepActions } from './step-actions';

type FeatureLabelKey = keyof Messages['onboarding']['plan']['features'];

export interface PlanStepProps {
  readonly plans: readonly PlanDto[];
  readonly value: PlanStepValues;
  readonly onSubmit: (value: PlanStepValues) => void;
}

function formatPrice(amount: PlanDto['priceMonth'], locale: string): string {
  return Money.fromJSON(amount).format({ locale, trimZeroFraction: true });
}

const CARD_LIMITS = ['locations', 'staff', 'products'] as const;

function PlanSummary({ plan, locale }: { readonly plan: PlanDto; readonly locale: string }) {
  const t = useTranslations('onboarding.plan');
  return (
    <span className="grid gap-3 pt-1">
      {plan.code === RECOMMENDED_PLAN_CODE ? (
        <Badge variant="secondary" className="justify-self-start">
          {t('recommended')}
        </Badge>
      ) : null}
      <span className="grid">
        <span className="font-display text-2xl font-bold text-foreground">
          {isFree(plan)
            ? t('free')
            : t('perMonth', { price: formatPrice(plan.priceMonth, locale) })}
        </span>
        {isFree(plan) ? null : (
          <span className="text-xs">
            {t('perYear', { price: formatPrice(plan.priceYear, locale) })}
          </span>
        )}
      </span>
      {plan.description ? <span>{plan.description}</span> : null}
      <span className="grid gap-1">
        {CARD_LIMITS.map((key) => {
          const limit = plan.limits[key];
          return (
            <span key={key} className="flex justify-between gap-2">
              <span>{t(`limits.${key}`)}</span>
              <span className="font-medium text-foreground tabular-nums">
                {limit === null || limit === undefined
                  ? t('unlimited')
                  : limit.toLocaleString('en-IN')}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

function PlanComparison({ plans }: { readonly plans: readonly PlanDto[] }) {
  const t = useTranslations('onboarding.plan');
  const rows = comparisonRows(plans);
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{t('feature')}</TableHead>
            {plans.map((plan) => (
              <TableHead key={plan.code} scope="col" className="text-center">
                {plan.name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableHead scope="row" className="font-normal text-foreground">
                {row.kind === 'limit'
                  ? t(`limits.${row.key}`)
                  : // reason: every kernel feature key has a label under `plan.features`.
                    t(`features.${featureMessageKey(row.key) as FeatureLabelKey}`)}
              </TableHead>
              {row.kind === 'limit'
                ? row.values.map((value, index) => (
                    <TableCell
                      key={plans[index]?.code ?? index}
                      className="text-center tabular-nums"
                    >
                      {value === null ? t('unlimited') : value.toLocaleString('en-IN')}
                    </TableCell>
                  ))
                : row.values.map((included, index) => (
                    <TableCell key={plans[index]?.code ?? index} className="text-center">
                      {included ? (
                        <Check aria-label={t('included')} className="mx-auto size-4 text-success" />
                      ) : (
                        <Minus
                          aria-label={t('notIncluded')}
                          className="mx-auto size-4 text-muted-foreground"
                        />
                      )}
                    </TableCell>
                  ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Plan cards from `ListPlans` (INR prices, the main limits), the free trial of the top plan as a
 * toggle, and the full feature/limit table on demand.
 */
export function PlanStep({ plans, value, onSubmit }: PlanStepProps) {
  const t = useTranslations('onboarding.plan');
  const locale = useLocale();
  const trialId = useId();
  const sorted = sortPlans(plans);
  const offer = trialOffer(sorted);
  const [planCode, setPlanCode] = useState(value.planCode || sorted[0]?.code || '');
  const [trial, setTrial] = useState(value.trial);
  const trialAvailable = canTrial(sorted, planCode, offer);

  if (sorted.length === 0) {
    return <EmptyState title={t('emptyTitle')} description={t('emptyDescription')} />;
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit({ planCode, trial: trialAvailable && trial });
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-6">
      <RadioGroup
        value={planCode}
        onValueChange={setPlanCode}
        aria-label={t('choose')}
        className="grid gap-3 @2xl:grid-cols-3"
      >
        {sorted.map((plan) => (
          <RadioCard
            key={plan.code}
            value={plan.code}
            className="h-full"
            title={plan.name}
            description={<PlanSummary plan={plan} locale={locale} />}
          />
        ))}
      </RadioGroup>

      {offer && trialAvailable ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-4">
          <Sparkles aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
          <div className="grid flex-1 gap-1">
            <label htmlFor={trialId} className="text-sm font-medium">
              {t('trialToggle', { days: offer.days, plan: offer.planName })}
            </label>
            <p className="text-sm text-muted-foreground">
              {t('trialHint', { plan: offer.planName })}
            </p>
          </div>
          <Switch id={trialId} checked={trial} onCheckedChange={setTrial} />
        </div>
      ) : null}

      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="link"
            className="group px-0"
            trailingIcon={
              <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
            }
          >
            {t('compare')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-3">
          <PlanComparison plans={sorted} />
        </CollapsibleContent>
      </Collapsible>

      <StepActions />
    </form>
  );
}
