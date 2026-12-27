'use client';

import { type BusinessStatus } from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import { type SelectOption } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { CreditCard, Eye, PauseCircle, PlayCircle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { reactivateBusiness, suspendBusiness } from '../server/actions/businesses';
import { adminPaths } from '../shared/paths';
import { ReasonDialog } from '../shared/reason-dialog';
import { OverridePlanDialog } from './override-plan-dialog';

export interface BusinessActionsProps {
  readonly business: {
    readonly id: string;
    readonly displayName: string;
    readonly status: BusinessStatus;
    readonly planCode: string;
  };
  readonly currentCycle: 'month' | 'year' | null;
  readonly planOptions: readonly SelectOption[];
}

type OpenDialog = 'plan' | 'suspend' | 'reactivate' | null;

/**
 * The account actions of one business. Suspending is offered only for active businesses and
 * reactivating only for suspended ones (the module's state machine); closed businesses take no
 * action at all.
 */
export function BusinessActions({ business, currentCycle, planOptions }: BusinessActionsProps) {
  const t = useTranslations('admin.businesses');
  const [open, setOpen] = useState<OpenDialog>(null);
  if (business.status === 'closed') return null;
  const setDialog = (dialog: OpenDialog) => (next: boolean) => setOpen(next ? dialog : null);
  const name = business.displayName;

  return (
    <div role="group" aria-label={t('actions.label')} className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="sm"
        leadingIcon={<CreditCard />}
        onClick={() => setOpen('plan')}
      >
        {t('actions.overridePlan')}
      </Button>
      {business.status === 'active' ? (
        <Button
          variant="outline"
          size="sm"
          leadingIcon={<PauseCircle />}
          onClick={() => setOpen('suspend')}
        >
          {t('actions.suspend')}
        </Button>
      ) : null}
      {business.status === 'suspended' ? (
        <Button
          variant="outline"
          size="sm"
          leadingIcon={<PlayCircle />}
          onClick={() => setOpen('reactivate')}
        >
          {t('actions.reactivate')}
        </Button>
      ) : null}
      {business.status === 'active' || business.status === 'onboarding' ? (
        <Button asChild variant="ghost" size="sm" leadingIcon={<Eye />}>
          <Link href={adminPaths.impersonate(business.id)}>{t('actions.viewAs')}</Link>
        </Button>
      ) : null}

      <OverridePlanDialog
        open={open === 'plan'}
        onOpenChange={setDialog('plan')}
        organizationId={business.id}
        businessName={name}
        currentPlanCode={business.planCode}
        currentCycle={currentCycle}
        planOptions={planOptions}
      />
      <ReasonDialog
        open={open === 'suspend'}
        onOpenChange={setDialog('suspend')}
        title={t('suspend.title', { business: name })}
        description={t('suspend.description')}
        submitLabel={t('suspend.submit')}
        destructive
        onConfirm={(reason) => suspendBusiness({ organizationId: business.id, reason })}
        onDone={() => toast.success(t('suspend.done', { business: name }))}
      />
      <ReasonDialog
        open={open === 'reactivate'}
        onOpenChange={setDialog('reactivate')}
        title={t('reactivate.title', { business: name })}
        description={t('reactivate.description')}
        submitLabel={t('reactivate.submit')}
        onConfirm={(reason) => reactivateBusiness({ organizationId: business.id, reason })}
        onDone={() => toast.success(t('reactivate.done', { business: name }))}
      />
    </div>
  );
}
