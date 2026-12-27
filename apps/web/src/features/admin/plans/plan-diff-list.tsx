'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { MoneyText } from '@/components/money-text';
import { formatNumber } from '@/i18n/format';
import { cn } from '@/lib/cn';
import { isAdverse, type PlanChange } from '../model/plan-diff';

function FromTo({ from, to }: { readonly from: ReactNode; readonly to: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="text-muted-foreground line-through decoration-1">{from}</span>
      <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
      <span className="font-medium text-foreground">{to}</span>
    </span>
  );
}

/**
 * The plan editor's changes, before saving: each field's old and new value, features added or
 * removed, limits moved. Changes that are worse for current subscribers carry a warning badge.
 */
export function PlanDiffList({ changes }: { readonly changes: readonly PlanChange[] }) {
  const t = useTranslations('admin.plans.diff');
  const tFeatures = useTranslations('dashboard.features');
  const tLimits = useTranslations('dashboard.limits');
  const tCommon = useTranslations('admin.common');
  const locale = useLocale();
  if (changes.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  }
  const limitValue = (value: number | null) =>
    value === null ? tCommon('unlimited') : formatNumber(value, { locale });
  const money = (amount: string) => <MoneyText value={{ amount, currency: 'INR' }} />;
  const text = (value: string | null) => value ?? t('emptyValue');

  const describe = (change: PlanChange): { label: ReactNode; detail: ReactNode } => {
    switch (change.kind) {
      case 'text':
        return {
          label: t(`fields.${change.field}`),
          detail: <FromTo from={text(change.from)} to={text(change.to)} />,
        };
      case 'price':
        return {
          label: t(`fields.${change.field}`),
          detail: <FromTo from={money(change.from)} to={money(change.to)} />,
        };
      case 'number':
        return {
          label: t(`fields.${change.field}`),
          detail: (
            <FromTo
              from={formatNumber(change.from, { locale })}
              to={formatNumber(change.to, { locale })}
            />
          ),
        };
      case 'visibility':
        return {
          label: t('fields.visibility'),
          detail: (
            <FromTo
              from={change.from ? t('shown') : t('hiddenValue')}
              to={change.to ? t('shown') : t('hiddenValue')}
            />
          ),
        };
      case 'limit':
        return {
          label: tLimits(change.limit),
          detail: <FromTo from={limitValue(change.from)} to={limitValue(change.to)} />,
        };
      case 'featureAdded':
        return {
          label: (
            <span className="inline-flex items-center gap-1 text-success">
              <Plus aria-hidden="true" className="size-3.5" />
              {t('featureAdded', { feature: tFeatures(change.feature) })}
            </span>
          ),
          detail: null,
        };
      case 'featureRemoved':
        return {
          label: (
            <span className="inline-flex items-center gap-1 text-destructive">
              <Minus aria-hidden="true" className="size-3.5" />
              {t('featureRemoved', { feature: tFeatures(change.feature) })}
            </span>
          ),
          detail: null,
        };
    }
  };

  return (
    <ul className="grid gap-2" aria-label={t('title')}>
      {changes.map((change, index) => {
        const { label, detail } = describe(change);
        const adverse = isAdverse(change);
        return (
          <li
            key={`${change.kind}-${index}`}
            className={cn(
              'grid gap-1 rounded-lg border p-3 text-sm',
              adverse ? 'border-warning/50 bg-warning/5' : 'border-border',
            )}
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{label}</span>
              {adverse ? (
                <Badge variant="warning" size="sm">
                  {t('adverse')}
                </Badge>
              ) : null}
            </span>
            {detail}
          </li>
        );
      })}
    </ul>
  );
}
