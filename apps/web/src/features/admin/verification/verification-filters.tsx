'use client';

import { VERIFICATION_STATUSES } from '@pravah/platform-admin';
import { useTranslations } from 'next-intl';
import { UrlSelectFilter } from '../shared/url-filters';

/** The queue's status filter: pending by default, or any decision, or everything. */
export function VerificationFilters() {
  const t = useTranslations('admin.verification.filters');
  const tStatus = useTranslations('admin.status.verification');
  return (
    <UrlSelectFilter
      param="status"
      label={t('status')}
      defaultValue="pending"
      options={[
        ...VERIFICATION_STATUSES.map((status) => ({ value: status, label: tStatus(status) })),
        { value: 'all', label: t('all') },
      ]}
    />
  );
}
