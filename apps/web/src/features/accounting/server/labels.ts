import 'server-only';
import { getTranslations } from 'next-intl/server';
import { type AppLocale } from '@/i18n/config';
import { type Messages } from '@/i18n/messages';
import { humanizeKey } from '../model/chart-tree';

type AccountingMessages = Messages['dashboard']['accounting'];
type GroupKey = keyof AccountingMessages['groups'];
type SourceKey = keyof AccountingMessages['sources'];

export interface LedgerLabels {
  readonly group: (groupKey: string) => string;
  readonly source: (sourceType: string | null) => string;
}

/**
 * Server Components' version of `useGroupLabel` / `useSourceLabel` (same fallbacks), in the
 * request's language or in `locale` (PDFs always use en-IN).
 */
export async function getLedgerLabels(locale?: AppLocale): Promise<LedgerLabels> {
  const [tGroups, tSources] = await Promise.all([
    locale
      ? getTranslations({ locale, namespace: 'dashboard.accounting.groups' })
      : getTranslations('dashboard.accounting.groups'),
    locale
      ? getTranslations({ locale, namespace: 'dashboard.accounting.sources' })
      : getTranslations('dashboard.accounting.sources'),
  ]);
  return {
    group: (groupKey) =>
      tGroups.has(groupKey as GroupKey) ? tGroups(groupKey as GroupKey) : humanizeKey(groupKey),
    source: (sourceType) => {
      const key = sourceType ?? 'other';
      return tSources.has(key as SourceKey) ? tSources(key as SourceKey) : humanizeKey(key);
    },
  };
}
