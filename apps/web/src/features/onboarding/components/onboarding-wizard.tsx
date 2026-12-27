'use client';

import { Card, CardContent, CardDescription, CardHeader } from '@pravah/ui-web/components/card';
import type { Route } from 'next';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { ROUTES } from '@/lib/routing/paths';
import { dashboardBase } from '@/navigation/dashboard';
import {
  isDashboardLinkStep,
  isReachable,
  isSetupStep,
  nextStepKey,
  previousStepKey,
  type WizardStepKey,
} from '../lib/steps';
import { stepHref, type WizardView } from '../lib/view';
import { type BusinessStepValues, type PlanStepValues, type ProfileStepValues } from '../schemas';
import {
  createBusiness,
  createFirstProduct,
  saveAddress,
  saveBranding,
  saveOpeningHours,
  saveTaxDetails,
  updateBusiness,
  updateProfile,
} from '../server/actions';
import { BusinessStep } from './business-step';
import { PlanStep } from './plan-step';
import { ProfileStep } from './profile-step';
import { ProgressChecklist } from './progress-checklist';
import { StepSkeleton } from './step-skeleton';

/*
 * Steps after the business exists load on demand: only one is on screen at a time, and the
 * uploader (Supabase Storage client), map and editors stay out of the first page load.
 */
const loading = () => <StepSkeleton />;
const BrandingStep = dynamic(() => import('./branding-step').then((m) => m.BrandingStep), {
  loading,
});
const TaxStep = dynamic(() => import('./tax-step').then((m) => m.TaxStep), { loading });
const AddressStep = dynamic(() => import('./address-step').then((m) => m.AddressStep), { loading });
const HoursStep = dynamic(() => import('./hours-step').then((m) => m.HoursStep), { loading });
const ProductStep = dynamic(() => import('./product-step').then((m) => m.ProductStep), { loading });
const PlanSummary = dynamic(() => import('./simple-steps').then((m) => m.PlanSummary), { loading });
const DashboardLinkStepPanel = dynamic(
  () => import('./simple-steps').then((m) => m.DashboardLinkStepPanel),
  { loading },
);
const SampleDataStep = dynamic(() => import('./simple-steps').then((m) => m.SampleDataStep), {
  loading,
});
const FinishStep = dynamic(() => import('./simple-steps').then((m) => m.FinishStep), { loading });

export interface OnboardingWizardProps {
  readonly view: WizardView;
  /** `localhost:3000/b/`: how the public page address starts. */
  readonly storefrontPrefix: string;
}

interface SetupDraft {
  readonly plan: PlanStepValues;
  readonly business: BusinessStepValues;
  readonly profile: ProfileStepValues;
}

/**
 * The onboarding wizard. Before the business exists the set-up steps run in the browser (plan →
 * type → profile) and the profile step creates it with everything at once; afterwards every step
 * is a page (`?org=&step=`), each save is a Server Action that marks the checklist and moves on,
 * so leaving and coming back resumes from the server's state.
 */
export function OnboardingWizard({ view, storefrontPrefix }: OnboardingWizardProps) {
  const t = useTranslations('onboarding');
  const router = useRouter();
  const org = view.organization;
  const [setupStep, setSetupStep] = useState<WizardStepKey>(view.current);
  const [draft, setDraft] = useState<SetupDraft>({
    plan: { planCode: view.preselectedPlan ?? '', trial: true },
    business: { businessType: '', categoryKeys: [] },
    profile: { displayName: '', legalName: '', slug: '' },
  });
  const [productKey] = useState(() => crypto.randomUUID());
  const current = view.phase === 'setup' ? setupStep : view.current;

  const open = useCallback(
    (key: WizardStepKey) => {
      if (view.phase === 'setup') setSetupStep(key);
      else router.push(stepHref(key, org?.slug ?? null) as Route);
    },
    [org?.slug, router, view.phase],
  );
  const back = () => {
    const previous = previousStepKey(current);
    if (previous && isReachable(previous, view.phase)) open(previous);
  };
  const skip = () => open(nextStepKey(current) ?? 'finish');
  const canOpen = (key: WizardStepKey) => {
    if (view.phase === 'organization') return true;
    // Before creation only steps already passed can be reopened.
    const order: readonly WizardStepKey[] = ['plan', 'business_type', 'profile'];
    return isSetupStep(key) && order.indexOf(key) < order.indexOf(current);
  };

  const body = (() => {
    if (current === 'plan') {
      return view.phase === 'setup' ? (
        <PlanStep
          plans={view.plans}
          value={draft.plan}
          onSubmit={(plan) => {
            setDraft((d) => ({ ...d, plan }));
            setSetupStep('business_type');
          }}
        />
      ) : (
        <PlanSummary subscription={view.subscription} onContinue={skip} />
      );
    }
    if (current === 'business_type') {
      return org ? (
        <BusinessStep
          value={{ businessType: org.businessType, categoryKeys: [...org.categoryKeys] }}
          onSave={(values) =>
            updateBusiness({ ...values, orgSlug: org.slug, expectedVersion: org.version })
          }
          onBack={back}
          submitLabel={t('nav.save')}
        />
      ) : (
        <BusinessStep
          value={draft.business}
          onSave={(business) => {
            setDraft((d) => ({ ...d, business }));
            setSetupStep('profile');
          }}
          onBack={back}
        />
      );
    }
    if (current === 'profile') {
      return org ? (
        <ProfileStep
          value={{ displayName: org.displayName, legalName: org.legalName, slug: org.slug }}
          slugLocked
          storefrontPrefix={storefrontPrefix}
          onSave={(values) =>
            updateProfile({
              orgSlug: org.slug,
              displayName: values.displayName,
              legalName: values.legalName,
              expectedVersion: org.version,
            })
          }
          onBack={back}
          submitLabel={t('nav.save')}
        />
      ) : (
        <ProfileStep
          value={draft.profile}
          slugLocked={false}
          storefrontPrefix={storefrontPrefix}
          onSave={(profile) => {
            setDraft((d) => ({ ...d, profile }));
            return createBusiness({ ...draft.plan, ...draft.business, ...profile });
          }}
          onBack={back}
        />
      );
    }
    if (!org) return null;
    switch (current) {
      case 'branding':
        return (
          <BrandingStep
            organization={org}
            onSave={(values) => saveBranding({ ...values, orgSlug: org.slug })}
            onBack={back}
            onSkip={skip}
          />
        );
      case 'tax_details':
        return (
          <TaxStep
            tax={view.tax ?? { gstin: null, pan: null }}
            onSave={(values) => saveTaxDetails({ ...values, orgSlug: org.slug })}
            onBack={back}
            onSkip={skip}
          />
        );
      case 'address':
        return (
          <AddressStep
            branch={view.branch}
            onSave={(values) => saveAddress({ ...values, orgSlug: org.slug })}
            onBack={back}
          />
        );
      case 'opening_hours':
        return (
          <HoursStep
            hours={view.branch?.openingHours ?? { weekly: {}, holidays: [] }}
            onSave={(values) => saveOpeningHours({ ...values, orgSlug: org.slug })}
            onBack={back}
            onSkip={skip}
          />
        );
      case 'first_product':
        return (
          <ProductStep
            onSave={(values) =>
              createFirstProduct({ ...values, orgSlug: org.slug, idempotencyKey: productKey })
            }
            onBack={back}
            onSkip={skip}
          />
        );
      case 'sample_data':
        return (
          <SampleDataStep
            orgSlug={org.slug}
            loaded={view.sampleDataLoaded}
            onBack={back}
            onContinue={skip}
          />
        );
      case 'finish':
        return <FinishStep states={view.states} orgSlug={org.slug} onOpen={open} onBack={back} />;
      default:
        return isDashboardLinkStep(current) ? (
          <DashboardLinkStepPanel
            step={current}
            status={view.states.find((s) => s.key === current)?.status ?? 'later'}
            orgSlug={org.slug}
            active={org.active}
            onBack={back}
            onContinue={skip}
          />
        ) : null;
    }
  })();

  const index = view.states.findIndex((s) => s.key === current);
  return (
    <div className="@container mx-auto grid w-full max-w-6xl grid-cols-1 gap-6">
      <header className="grid gap-2">
        <h1 className="font-display text-2xl leading-tight font-bold tracking-tight sm:text-3xl">
          {t('header.title')}
        </h1>
        <p className="max-w-2xl text-muted-foreground">{t('header.description')}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {org ? (
            <>
              <Link
                href={dashboardBase(org.slug) as Route}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {t('header.exit')}
              </Link>
              {org.active ? null : (
                <Link
                  href={'/onboarding?new=1' as Route}
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {t('header.startAnother')}
                </Link>
              )}
            </>
          ) : (
            <Link
              href={ROUTES.account as Route}
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {t('header.notBusiness')}
            </Link>
          )}
        </div>
      </header>
      <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-[16rem_minmax(0,1fr)] @3xl:items-start">
        <ProgressChecklist
          states={view.states}
          current={current}
          percent={view.percent}
          onOpen={open}
          canOpen={canOpen}
        />
        <Card>
          <CardHeader className="space-y-1">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t('progress.stepOf', { index: index + 1, total: view.states.length })}
            </p>
            <h2 id="onboarding-step-title" className="font-display text-xl font-semibold">
              {t(`steps.${current}.title`)}
            </h2>
            <CardDescription>{t(`steps.${current}.description`)}</CardDescription>
          </CardHeader>
          <CardContent>
            <section aria-labelledby="onboarding-step-title">{body}</section>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
