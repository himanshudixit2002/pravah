'use client';

import {
  BLOCKLIST_KINDS,
  RISK_SIGNAL_KINDS,
  RISK_SIGNAL_STATUSES,
} from '@pravah/platform-admin';
import { useTranslations } from 'next-intl';
import { UrlSelectFilter, UrlSwitchFilter } from '../shared/url-filters';

/** Minimum scores worth filtering by (risk scores run 0 to 100). */
const SCORE_STEPS = ['50', '70', '90'] as const;

/** Status (open by default), activity and minimum score of the risk signal list. */
export function RiskSignalFilters() {
  const t = useTranslations('admin.fraud');
  const tStatus = useTranslations('admin.status.risk');
  return (
    <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
      <UrlSelectFilter
        param="status"
        label={t('signals.filters.status')}
        defaultValue="open"
        options={RISK_SIGNAL_STATUSES.map((status) => ({ value: status, label: tStatus(status) }))}
      />
      <UrlSelectFilter
        param="kind"
        label={t('signals.filters.kind')}
        anyLabel={t('signals.filters.anyKind')}
        options={RISK_SIGNAL_KINDS.map((kind) => ({ value: kind, label: t(`kinds.${kind}`) }))}
      />
      <UrlSelectFilter
        param="minScore"
        label={t('signals.filters.minScore')}
        anyLabel={t('signals.filters.anyScore')}
        options={SCORE_STEPS.map((score) => ({ value: score, label: `${score}+` }))}
      />
    </div>
  );
}

/** Type of blocked value and whether expired entries show. */
export function BlocklistFilters() {
  const t = useTranslations('admin.fraud.blocklist');
  return (
    <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
      <UrlSelectFilter
        param="kind"
        label={t('filters.kind')}
        anyLabel={t('filters.anyKind')}
        options={BLOCKLIST_KINDS.map((kind) => ({ value: kind, label: t(`kinds.${kind}`) }))}
      />
      <UrlSwitchFilter param="expired" label={t('filters.showExpired')} className="sm:pb-2" />
    </div>
  );
}
