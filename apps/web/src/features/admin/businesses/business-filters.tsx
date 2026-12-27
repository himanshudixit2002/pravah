'use client';

import { BUSINESS_STATUSES } from '@pravah/platform-admin';
import { type SelectOption } from '@pravah/ui-web/components/select';
import { useTranslations } from 'next-intl';
import { UrlSelectFilter } from '../shared/url-filters';

/** Status, plan, verification and business type filters of the business list (URL-synced). */
export function BusinessFilters({
  planOptions,
  typeOptions,
}: {
  readonly planOptions: readonly SelectOption[];
  readonly typeOptions: readonly SelectOption[];
}) {
  const t = useTranslations('admin.businesses.filters');
  const tStatus = useTranslations('admin.status.business');
  return (
    <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
      <UrlSelectFilter
        param="status"
        label={t('status')}
        anyLabel={t('anyStatus')}
        options={BUSINESS_STATUSES.map((status) => ({ value: status, label: tStatus(status) }))}
      />
      <UrlSelectFilter param="plan" label={t('plan')} anyLabel={t('anyPlan')} options={planOptions} />
      <UrlSelectFilter
        param="verified"
        label={t('verified')}
        anyLabel={t('anyVerification')}
        options={[
          { value: 'yes', label: t('verifiedYes') },
          { value: 'no', label: t('verifiedNo') },
        ]}
      />
      <UrlSelectFilter param="type" label={t('type')} anyLabel={t('anyType')} options={typeOptions} />
    </div>
  );
}
