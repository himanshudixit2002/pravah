'use client';

import type { ImportPreviewDto, ImportRowResultDto } from '@pravah/catalog';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  DataTable,
  createDataTableColumns,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { StatCard } from '@pravah/ui-web/components/stat-card';
import { Switch } from '@pravah/ui-web/components/switch';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { formatNumber } from '@/i18n/format';
import type { Messages } from '@/i18n/messages';
import { useErrorText } from '../shared/use-error-text';

type IssueKey = keyof Messages['dashboard']['catalog']['import']['issues'];

const ACTION_VARIANT = { create: 'success', update: 'info', error: 'destructive' } as const;
const VIRTUALIZE_FROM = 60;

export interface ImportPreviewProps {
  readonly preview: ImportPreviewDto;
}

/**
 * The validation preview of an import: counts of products to create and update, and every row
 * with its action and issues (code translated, column named). "Only rows with errors" narrows a
 * long file down to what needs fixing.
 */
export function ImportPreview({ preview }: ImportPreviewProps) {
  const t = useTranslations('dashboard.catalog.import.preview');
  const tIssues: { (key: IssueKey): string; has(key: string): boolean } = useTranslations(
    'dashboard.catalog.import.issues',
  );
  const locale = useLocale();
  const errorText = useErrorText();
  const [onlyErrors, setOnlyErrors] = useState(preview.errors > 0);
  const rows = onlyErrors ? preview.rows.filter((row) => row.action === 'error') : preview.rows;
  const issueText = (code: string) =>
    tIssues.has(code)
      ? tIssues(code as IssueKey)
      : (errorText(code) ?? errorText('FIELD_INVALID') ?? code);

  const col = createDataTableColumns<ImportRowResultDto>();
  const columns: readonly DataTableColumn<ImportRowResultDto>[] = col.columns([
    col.accessor('rowNumber', {
      header: t('row'),
      enableSorting: false,
      enableHiding: false,
      cell: ({ getValue }) => <span className="tabular-nums">{formatNumber(getValue(), { locale })}</span>,
    }),
    col.accessor('sku', {
      header: t('sku'),
      enableSorting: false,
      cell: ({ getValue }) => <span className="font-mono text-xs">{getValue() ?? '—'}</span>,
    }),
    col.accessor('action', {
      header: t('action'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <Badge variant={ACTION_VARIANT[getValue()]} size="sm">
          {t(`actions.${getValue()}`)}
        </Badge>
      ),
    }),
    col.accessor('issues', {
      header: t('issues'),
      enableSorting: false,
      cell: ({ getValue }) => {
        const issues = getValue();
        if (issues.length === 0) return <span className="text-muted-foreground">—</span>;
        return (
          <ul className="flex flex-col gap-1">
            {issues.map((issue, index) => (
              <li key={`${issue.code}-${index}`} className="text-sm text-destructive">
                {issue.column ? <span className="font-mono text-xs">{issue.column}: </span> : null}
                {issueText(issue.code)}
              </li>
            ))}
          </ul>
        );
      },
    }),
  ]);

  return (
    <section className="flex flex-col gap-4" aria-label={t('title')}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t('total')} value={formatNumber(preview.totalRows, { locale })} />
        <StatCard label={t('creates')} value={formatNumber(preview.creates, { locale })} />
        <StatCard label={t('updates')} value={formatNumber(preview.updates, { locale })} />
        <StatCard label={t('errors')} value={formatNumber(preview.errors, { locale })} />
      </div>
      {preview.errors > 0 ? (
        <Switch checked={onlyErrors} onCheckedChange={setOnlyErrors} label={t('onlyErrors')} />
      ) : null}
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => String(row.rowNumber)}
        virtualize={rows.length > VIRTUALIZE_FROM}
        height={480}
        density="compact"
        caption={t('title')}
        labels={{ empty: t('empty'), emptyDescription: t('emptyDescription') }}
      />
    </section>
  );
}
