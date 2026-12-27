'use client';

import { SimpleSelect } from '@pravah/ui-web/components/select';
import { useTranslations } from 'next-intl';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import {
  CUSTOMER_TYPES,
  LINK_FILTERS,
  type CustomerListParams,
} from '../model/list-params';
import { type SegmentOption } from '../server/load';

const ALL = 'all';

export interface CustomerFiltersProps {
  readonly params: CustomerListParams;
  readonly segments: readonly SegmentOption[];
}

/** Segment, customer type and link-state filters; each writes its URL key (the page re-queries). */
export function CustomerFilters({ params, segments }: CustomerFiltersProps) {
  const t = useTranslations('dashboard.customers.filters');
  const { update } = useTableUrl();
  const set = (key: string) => (value: string) =>
    update({ filters: { [key]: value === ALL ? null : value } });

  return (
    <>
      <SimpleSelect
        aria-label={t('segment')}
        value={params.segmentId ?? ALL}
        onValueChange={set('segment')}
        className="w-full sm:w-52"
        options={[
          { value: ALL, label: t('allSegments') },
          ...segments.map((segment) => ({ value: segment.id, label: segment.name })),
        ]}
      />
      <SimpleSelect
        aria-label={t('type')}
        value={params.type ?? ALL}
        onValueChange={set('type')}
        className="w-full sm:w-40"
        options={[
          { value: ALL, label: t('allTypes') },
          ...CUSTOMER_TYPES.map((type) => ({ value: type, label: t(`types.${type}`) })),
        ]}
      />
      <SimpleSelect
        aria-label={t('linked')}
        value={params.linked ?? ALL}
        onValueChange={set('linked')}
        className="w-full sm:w-44"
        options={[
          { value: ALL, label: t('allLinks') },
          ...LINK_FILTERS.map((state) => ({ value: state, label: t(`links.${state}`) })),
        ]}
      />
    </>
  );
}
