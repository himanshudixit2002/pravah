'use client';

import {
  IMPORT_COLUMNS,
  type ImportCommitDto,
  type ImportPreviewDto,
  type ImportPreviewRowDto,
} from '@pravah/customers';
import { Badge, type BadgeProps } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  createDataTableColumns,
  DataTable,
  type DataTableColumn,
} from '@pravah/ui-web/components/data-table';
import { FileDropzone, formatBytes } from '@pravah/ui-web/components/file-dropzone';
import { StatCard } from '@pravah/ui-web/components/stat-card';
import { Stepper } from '@pravah/ui-web/components/stepper';
import { toast } from '@pravah/ui-web/components/toaster';
import { Download, FileCheck2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Alert } from '@/features/sales/common/alert';
import { downloadText } from '@/features/sales/common/download';
import { customerRoutes } from '@/features/sales/common/routes';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import { commitImportAction, previewImportAction } from '../../server/actions';

/** The module refuses files above this size before parsing; checked here first for a fast answer. */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const VIRTUALIZE_FROM = 40;

type Stage =
  | { readonly kind: 'upload' }
  | { readonly kind: 'preview'; readonly csv: string; readonly preview: ImportPreviewDto }
  | { readonly kind: 'done'; readonly result: ImportCommitDto };

const ACTION_VARIANT: Record<ImportPreviewRowDto['action'], NonNullable<BadgeProps['variant']>> = {
  create: 'success',
  update: 'info',
  invalid: 'destructive',
};

/** A CSV with only the header row, in the column order the module expects. */
export function importTemplate(): string {
  return `${IMPORT_COLUMNS.join(',')}\n`;
}

/**
 * CSV import in three steps: pick a file, check the module's per-row preview (create, update or
 * invalid, with the reasons), then import the valid rows in one transaction and see the results.
 */
export function ImportWizard({ orgSlug }: { readonly orgSlug: string }) {
  const t = useTranslations('dashboard.customers.import');
  const format = useFormatter();
  const messageFor = useActionErrorMessage();
  const [stage, setStage] = useState<Stage>({ kind: 'upload' });
  const [files, setFiles] = useState<File[]>([]);
  const [pending, startTransition] = useTransition();

  const previewFile = (file: File) =>
    startTransition(async () => {
      const csv = await file.text();
      const result = await previewImportAction({ orgSlug, csv });
      if (!result.ok) {
        toast.error(messageFor(result.error));
        return;
      }
      setStage({ kind: 'preview', csv, preview: result.data });
    });

  const commit = (csv: string) =>
    startTransition(async () => {
      const result = await commitImportAction({ orgSlug, csv });
      if (!result.ok) {
        toast.error(messageFor(result.error));
        return;
      }
      toast.success(t('imported', { created: result.data.created, updated: result.data.updated }));
      setStage({ kind: 'done', result: result.data });
    });

  const step = stage.kind === 'upload' ? 0 : stage.kind === 'preview' ? 1 : 2;

  return (
    <div className="grid gap-6">
      <Stepper
        activeIndex={step}
        labels={{
          step: (index, total) => t('steps.progress', { index, total }),
          complete: t('steps.complete'),
          current: t('steps.current'),
          error: t('steps.error'),
        }}
        steps={[
          { id: 'upload', title: t('steps.upload') },
          { id: 'preview', title: t('steps.preview') },
          { id: 'done', title: t('steps.done') },
        ]}
      />
      {stage.kind === 'upload' ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('uploadTitle')}</CardTitle>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<Download />}
              onClick={() => downloadText(importTemplate(), 'customers-template.csv')}
            >
              {t('template')}
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              {t('columnsHint', { columns: IMPORT_COLUMNS.join(', ') })}
            </p>
            <FileDropzone
              accept={['.csv', 'text/csv']}
              maxFiles={1}
              maxSizeBytes={MAX_FILE_BYTES}
              files={files}
              onFilesAccepted={(accepted) => setFiles(accepted.slice(0, 1))}
              onFilesRejected={() => toast.error(t('rejected', { size: formatBytes(MAX_FILE_BYTES) }))}
              onRemove={() => setFiles([])}
              labels={{ title: t('dropTitle'), browse: t('browse') }}
            />
            <div className="flex justify-end">
              <Button
                leadingIcon={<FileCheck2 />}
                disabled={files.length === 0}
                loading={pending}
                onClick={() => {
                  const [file] = files;
                  if (file) previewFile(file);
                }}
              >
                {t('check')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
      {stage.kind === 'preview' ? (
        <div className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={t('summary.total')} value={format.number(stage.preview.totalRows)} />
            <StatCard label={t('summary.create')} value={format.number(stage.preview.toCreate)} />
            <StatCard label={t('summary.update')} value={format.number(stage.preview.toUpdate)} />
            <StatCard label={t('summary.invalid')} value={format.number(stage.preview.invalidRows)} />
          </div>
          {stage.preview.invalidRows > 0 ? (
            <Alert tone="warning" title={t('invalidTitle')}>
              {t('invalidHint', { count: stage.preview.invalidRows })}
            </Alert>
          ) : null}
          <PreviewTable rows={stage.preview.rows} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => {
                setFiles([]);
                setStage({ kind: 'upload' });
              }}
            >
              {t('chooseAnother')}
            </Button>
            <Button
              leadingIcon={<Upload />}
              loading={pending}
              disabled={stage.preview.validRows === 0}
              onClick={() => commit(stage.csv)}
            >
              {t('commit', { count: stage.preview.validRows })}
            </Button>
          </div>
        </div>
      ) : null}
      {stage.kind === 'done' ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('doneTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard label={t('summary.created')} value={format.number(stage.result.created)} />
              <StatCard label={t('summary.updated')} value={format.number(stage.result.updated)} />
              <StatCard label={t('summary.failed')} value={format.number(stage.result.failed)} />
            </div>
            {stage.result.failed > 0 ? (
              <ul className="grid gap-1 text-sm">
                {stage.result.rows
                  .filter((row) => row.action === 'failed')
                  .map((row) => (
                    <li key={row.rowNumber} className="text-destructive">
                      {t('failedRow', { row: row.rowNumber, error: row.error ?? '' })}
                    </li>
                  ))}
              </ul>
            ) : null}
            <div className="flex justify-end">
              <Button asChild>
                <Link href={customerRoutes.customers(orgSlug)}>{t('backToCustomers')}</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function PreviewTable({ rows }: { readonly rows: readonly ImportPreviewRowDto[] }) {
  const t = useTranslations('dashboard.customers.import');
  const col = createDataTableColumns<ImportPreviewRowDto>();
  const columns: readonly DataTableColumn<ImportPreviewRowDto>[] = col.columns([
    col.accessor('rowNumber', { header: t('columns.row'), enableSorting: false }),
    col.accessor('action', {
      header: t('columns.action'),
      enableSorting: false,
      cell: ({ getValue }) => (
        <Badge variant={ACTION_VARIANT[getValue()]} size="sm">
          {t(`actions.${getValue()}`)}
        </Badge>
      ),
    }),
    col.accessor('displayName', { header: t('columns.name'), enableSorting: false }),
    col.display({
      id: 'contact',
      header: t('columns.contact'),
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {[row.original.phone, row.original.email].filter(Boolean).join(' · ') || '—'}
        </span>
      ),
    }),
    col.accessor('errors', {
      header: t('columns.errors'),
      enableSorting: false,
      cell: ({ getValue }) =>
        getValue().length === 0 ? null : (
          <span className="text-sm text-destructive">{getValue().join('; ')}</span>
        ),
    }),
  ]);
  const virtualize = rows.length > VIRTUALIZE_FROM;
  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(row) => String(row.rowNumber)}
      virtualize={virtualize}
      height={virtualize ? 520 : undefined}
      estimateRowHeight={48}
      stickyHeader
      density="compact"
      caption={t('caption')}
    />
  );
}
