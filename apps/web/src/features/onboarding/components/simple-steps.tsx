'use client';

import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { CircleCheck, ExternalLink, PartyPopper } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useTransition } from 'react';
import { dashboardBase } from '@/navigation/dashboard';
import {
  DASHBOARD_LINK_STEPS,
  type DashboardLinkStep,
  type StepState,
  type WizardStepKey,
} from '../lib/steps';
import { type WizardSubscription } from '../lib/view';
import { loadSampleDataAction } from '../server/actions';
import { StepActions } from './step-actions';

/** After the business exists the plan is managed from Billing; the wizard shows where it stands. */
export function PlanSummary({
  subscription,
  onContinue,
}: {
  readonly subscription: WizardSubscription | null;
  readonly onContinue: () => void;
}) {
  const t = useTranslations('onboarding.plan');
  const format = useFormatter();
  return (
    <div className="grid gap-5">
      {subscription ? (
        <div className="grid gap-1 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <p className="font-medium">{t('current', { plan: subscription.planName })}</p>
          {subscription.trialEndsAt ? (
            <p className="text-muted-foreground">
              {t('trialEnds', {
                date: format.dateTime(new Date(subscription.trialEndsAt), 'short'),
              })}
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground">{t('manage')}</p>
      <StepActions onContinue={onContinue} />
    </div>
  );
}

/** Payout, first invoice and first campaign: done in the dashboard page of the module that owns them. */
export function DashboardLinkStepPanel({
  step,
  status,
  orgSlug,
  active,
  onBack,
  onContinue,
}: {
  readonly step: DashboardLinkStep;
  readonly status: StepState['status'];
  readonly orgSlug: string;
  /** Required steps are done; the dashboard pages expect an active business. */
  readonly active: boolean;
  readonly onBack: () => void;
  readonly onContinue: () => void;
}) {
  const t = useTranslations('onboarding');
  const href = `${dashboardBase(orgSlug)}/${DASHBOARD_LINK_STEPS[step]}`;
  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">{t(`later.${step}`)}</p>
      {status === 'done' ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
          <CircleCheck aria-hidden="true" className="size-4" /> {t('progress.done')}
        </p>
      ) : active ? (
        <Button
          asChild
          variant="outline"
          className="justify-self-start"
          trailingIcon={<ExternalLink />}
        >
          <Link href={href as Route}>{t('later.open')}</Link>
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t('later.afterSetup')}</p>
      )}
      <StepActions onBack={onBack} onContinue={onContinue} />
    </div>
  );
}

/** "Load sample data": example products and customers through the module use cases. */
export function SampleDataStep({
  orgSlug,
  loaded,
  onBack,
  onContinue,
}: {
  readonly orgSlug: string;
  readonly loaded: boolean;
  readonly onBack: () => void;
  readonly onContinue: () => void;
}) {
  const t = useTranslations('onboarding.sampleData');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const load = () => {
    startTransition(async () => {
      const result = await loadSampleDataAction({ orgSlug });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        t('loaded', { products: result.data.products, customers: result.data.customers }),
      );
      router.refresh();
    });
  };
  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">{t('description')}</p>
      {loaded ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
          <CircleCheck aria-hidden="true" className="size-4" /> {t('alreadyLoaded')}
        </p>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          onClick={load}
          loading={pending}
        >
          {t('load')}
        </Button>
      )}
      <StepActions onBack={onBack} onContinue={onContinue} />
    </div>
  );
}

/** The end: what is still required (with links), else the optional count and the dashboard. */
export function FinishStep({
  states,
  orgSlug,
  onOpen,
  onBack,
}: {
  readonly states: readonly StepState[];
  readonly orgSlug: string;
  readonly onOpen: (key: WizardStepKey) => void;
  readonly onBack: () => void;
}) {
  const t = useTranslations('onboarding');
  const required = states.filter((s) => s.required && s.status !== 'done');
  const optional = states.filter(
    (s) => !s.required && s.status !== 'done' && s.key !== 'finish' && s.key !== 'sample_data',
  ).length;
  if (required.length > 0) {
    return (
      <div className="grid gap-4">
        <p className="text-sm font-medium">{t('finish.requiredMissing')}</p>
        <ul className="grid gap-2">
          {required.map((step) => (
            <li key={step.key}>
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => onOpen(step.key)}
              >
                {t(`steps.${step.key}.title`)}
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex border-t border-border pt-5">
          <Button type="button" variant="ghost" onClick={onBack}>
            {t('nav.back')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid justify-items-center gap-4 py-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-success/10 text-success">
        <PartyPopper aria-hidden="true" className="size-7" />
      </span>
      <p className="max-w-md text-sm text-muted-foreground">{t('finish.description')}</p>
      {optional > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('finish.remaining', { count: optional })}
        </p>
      ) : null}
      <Button asChild size="lg">
        <Link href={dashboardBase(orgSlug) as Route}>{t('finish.goToDashboard')}</Link>
      </Button>
    </div>
  );
}
