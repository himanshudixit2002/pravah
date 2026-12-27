'use client';

import { Combobox } from '@pravah/ui-web/components/combobox';
import { Switch } from '@pravah/ui-web/components/switch';
import { useTranslations } from 'next-intl';
import { useId } from 'react';

export interface BranchOption {
  readonly id: string;
  readonly name: string;
}

/**
 * Where a member works: every branch (`null`) or only the chosen ones. Branch-scoped members see
 * only their branches' data (RLS and the use cases enforce it).
 */
export function BranchScopeField({
  branches,
  value,
  onChange,
  invalid,
}: {
  readonly branches: readonly BranchOption[];
  readonly value: readonly string[] | null;
  readonly onChange: (next: string[] | null) => void;
  readonly invalid?: boolean;
}) {
  const t = useTranslations('dashboard.company.team.branchScope');
  const labelId = useId();
  if (branches.length <= 1) {
    return <p className="text-sm text-muted-foreground">{t('singleBranch')}</p>;
  }
  const limited = value !== null;
  return (
    <div className="grid gap-3">
      <Switch
        label={t('limit')}
        description={t('limitHint')}
        checked={limited}
        onCheckedChange={(checked) => onChange(checked ? [] : null)}
      />
      {limited ? (
        <div className="grid gap-2">
          <span id={labelId} className="text-sm font-medium">
            {t('branches')}
          </span>
          <Combobox
            multi
            aria-labelledby={labelId}
            invalid={invalid}
            options={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
            value={[...value]}
            onValueChange={(ids) => onChange(ids)}
            labels={{
              placeholder: t('placeholder'),
              searchPlaceholder: t('search'),
              empty: t('empty'),
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
