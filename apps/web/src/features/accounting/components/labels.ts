'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { type Messages } from '@/i18n/messages';
import { humanizeKey } from '../model/chart-tree';

type AccountingMessages = Messages['dashboard']['accounting'];
type GroupKey = keyof AccountingMessages['groups'];
type SourceKey = keyof AccountingMessages['sources'];

/**
 * Translated names for the free-text vocabularies of the ledger: account groups (templates seed
 * them, businesses add their own) and journal source types (one per posting rule). Known keys are
 * translated; custom ones are shown humanised rather than as raw keys.
 */
export function useGroupLabel(): (groupKey: string) => string {
  const t = useTranslations('dashboard.accounting.groups');
  return useCallback(
    (groupKey: string) =>
      t.has(groupKey as GroupKey) ? t(groupKey as GroupKey) : humanizeKey(groupKey),
    [t],
  );
}

export function useSourceLabel(): (sourceType: string | null) => string {
  const t = useTranslations('dashboard.accounting.sources');
  return useCallback(
    (sourceType: string | null) => {
      const key = sourceType ?? 'other';
      return t.has(key as SourceKey) ? t(key as SourceKey) : humanizeKey(key);
    },
    [t],
  );
}
