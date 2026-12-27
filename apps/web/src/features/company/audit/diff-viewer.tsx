'use client';

import type { AuditEntryDto } from '@pravah/audit';
import { useTranslations } from 'next-intl';

type Json = AuditEntryDto['before'];

/** Compact, readable JSON for one value: strings bare, objects and arrays as JSON. */
export function displayValue(value: Json): string {
  if (value === null) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Field rows from the stored shallow diff; a create or delete compares against nothing. */
export function diffRows(
  entry: Pick<AuditEntryDto, 'diff' | 'before' | 'after'>,
): { readonly field: string; readonly before: Json; readonly after: Json }[] {
  if (entry.diff) {
    return Object.entries(entry.diff)
      .map(([field, change]) => ({ field, before: change.before, after: change.after }))
      .sort((a, b) => a.field.localeCompare(b.field));
  }
  const fields = new Set([
    ...(isObject(entry.before) ? Object.keys(entry.before) : []),
    ...(isObject(entry.after) ? Object.keys(entry.after) : []),
  ]);
  return [...fields].sort().map((field) => ({
    field,
    before: isObject(entry.before) ? (entry.before[field] ?? null) : null,
    after: isObject(entry.after) ? (entry.after[field] ?? null) : null,
  }));
}

function isObject(value: Json): value is Readonly<Record<string, Json>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Before and after of every changed field (secrets were masked by the audit module before they were
 * stored). The `$value` row is a whole scalar or array value.
 */
export function DiffViewer({ entry }: { readonly entry: Pick<AuditEntryDto, 'diff' | 'before' | 'after'> }) {
  const t = useTranslations('dashboard.company.audit.diff');
  const rows = diffRows(entry);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{t('none')}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[28rem] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              {t('field')}
            </th>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              {t('before')}
            </th>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              {t('after')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.field} className="border-t border-border align-top">
              <th scope="row" className="px-3 py-2 text-left font-mono text-xs font-medium">
                {row.field === '$value' ? t('wholeValue') : row.field}
              </th>
              <td className="px-3 py-2 font-mono text-xs break-all text-destructive">
                <span className="sr-only">{t('before')}: </span>
                {displayValue(row.before)}
              </td>
              <td className="px-3 py-2 font-mono text-xs break-all text-success">
                <span className="sr-only">{t('after')}: </span>
                {displayValue(row.after)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
