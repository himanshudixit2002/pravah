'use client';

import { SimpleSelect } from '@pravah/ui-web/components/select';
import { useTableUrl } from '@/components/data-table/data-table-shell';

/** Picks the fiscal year of a page through the URL (`?fy=<id>`), so the view is shareable. */
export function FiscalYearSelect({
  id,
  years,
  value,
}: {
  readonly id: string;
  readonly years: readonly { readonly id: string; readonly label: string }[];
  readonly value: string;
}) {
  const { update, pending } = useTableUrl();
  return (
    <SimpleSelect
      id={id}
      value={value}
      disabled={pending}
      onValueChange={(next) => update({ filters: { fy: next } })}
      options={years.map((year) => ({ value: year.id, label: year.label }))}
    />
  );
}
