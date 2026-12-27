'use client';

import { JOURNAL_STATUSES } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { isIsoDate } from '../shared/dates';
import { useSourceLabel } from './labels';

const ALL = 'all';

/** Journal list filters, kept in the URL (`?status=posted&from=…&to=…`); a change restarts paging. */
export function JournalFilters({ sourceTypes }: { readonly sourceTypes: readonly string[] }) {
  const t = useTranslations('dashboard.accounting.journals.filters');
  const tStatus = useTranslations('dashboard.accounting.status');
  const sourceLabel = useSourceLabel();
  const id = useId();
  const { searchParams, update, pending } = useTableUrl();
  const status = searchParams.get('status') ?? ALL;
  const source = searchParams.get('source') ?? ALL;
  const from = searchParams.get('from') ?? '';
  const to = searchParams.get('to') ?? '';
  const set = (key: string, value: string | null) =>
    update({ filters: { [key]: value, cursor: null } });
  const active = status !== ALL || source !== ALL || from !== '' || to !== '';
  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <div className="grid w-full gap-1.5 sm:w-44">
        <Label htmlFor={`${id}-status`}>{t('status')}</Label>
        <SimpleSelect
          id={`${id}-status`}
          value={status}
          onValueChange={(value) => set('status', value === ALL ? null : value)}
          options={[
            { value: ALL, label: t('allStatuses') },
            ...JOURNAL_STATUSES.map((value) => ({ value, label: tStatus(value) })),
          ]}
        />
      </div>
      <div className="grid w-full gap-1.5 sm:w-48">
        <Label htmlFor={`${id}-source`}>{t('source')}</Label>
        <SimpleSelect
          id={`${id}-source`}
          value={source}
          onValueChange={(value) => set('source', value === ALL ? null : value)}
          options={[
            { value: ALL, label: t('allSources') },
            ...sourceTypes.map((value) => ({ value, label: sourceLabel(value) })),
          ]}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-from`}>{t('from')}</Label>
        <Input
          id={`${id}-from`}
          type="date"
          value={from}
          onChange={(event) =>
            set('from', isIsoDate(event.target.value) ? event.target.value : null)
          }
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-to`}>{t('to')}</Label>
        <Input
          id={`${id}-to`}
          type="date"
          value={to}
          onChange={(event) => set('to', isIsoDate(event.target.value) ? event.target.value : null)}
        />
      </div>
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          leadingIcon={<X />}
          onClick={() =>
            update({ filters: { status: null, source: null, from: null, to: null, cursor: null } })
          }
        >
          {t('clear')}
        </Button>
      ) : null}
    </div>
  );
}
