'use client';

import type { ImportPreviewDto } from '@pravah/catalog';
import type { FileDto } from '@pravah/files';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Stepper } from '@pravah/ui-web/components/stepper';
import { toast } from '@pravah/ui-web/components/toaster';
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { FileUpload } from '@/components/file-upload/file-upload';
import { formatNumber } from '@/i18n/format';
import { downloadText } from '../products/export-button';
import { catalogRoutes } from '../routes';
import { commitImportAction, previewImportAction } from '../server/import-actions';
import { ImportPreview } from './import-preview';
import { importTemplate, type TemplateColumn } from './template';

export interface ImportWizardProps {
  readonly orgSlug: string;
  readonly columns: readonly TemplateColumn[];
  readonly accept: readonly string[];
  readonly maxBytes: number;
  readonly maxRows: number;
}

type Step = 'upload' | 'review' | 'done';
const STEPS: readonly Step[] = ['upload', 'review', 'done'];

/**
 * Bulk import: upload a CSV (the files module keeps it, private), review the validation preview
 * with per-row errors, then commit. Nothing is written before the commit, and a commit with any
 * error row is refused, so a half-imported catalog cannot happen.
 */
export function ImportWizard({ orgSlug, columns, accept, maxBytes, maxRows }: ImportWizardProps) {
  const t = useTranslations('dashboard.catalog.import');
  const locale = useLocale();
  const [step, setStep] = useState<Step>('upload');
  const [file, setFile] = useState<FileDto | null>(null);
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [pending, startTransition] = useTransition();
  const [uploadKey, setUploadKey] = useState(0);

  const review = (uploaded: FileDto) => {
    setFile(uploaded);
    startTransition(async () => {
      const result = await previewImportAction({ orgSlug, fileId: uploaded.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setPreview(result.data);
      setStep('review');
    });
  };

  const commit = () => {
    if (file === null) return;
    startTransition(async () => {
      const result = await commitImportAction({ orgSlug, fileId: file.id });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      setPreview(result.data);
      setStep(result.data.committed ? 'done' : 'review');
    });
  };

  const restart = () => {
    setFile(null);
    setPreview(null);
    setStep('upload');
    setUploadKey((key) => key + 1);
  };

  const template = () => {
    const csv = importTemplate(columns, {
      name: t('template.name'),
      description: t('template.description'),
    });
    downloadText(csv, 'products-template.csv', 'text/csv');
  };

  const changes = preview ? preview.creates + preview.updates : 0;

  return (
    <div className="flex flex-col gap-6">
      <Stepper
        activeIndex={STEPS.indexOf(step)}
        steps={STEPS.map((id) => ({ id, title: t(`steps.${id}`) }))}
        labels={{
          step: (index, total) => t('stepOf', { index, total }),
          complete: t('stepComplete'),
          current: t('stepCurrent'),
          error: t('stepError'),
        }}
      />
      {step === 'upload' ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card>
            <CardHeader>
              <CardTitle>{t('uploadTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {t('uploadHint', { rows: formatNumber(maxRows, { locale }) })}
              </p>
              <FileUpload
                key={uploadKey}
                purpose="import"
                orgSlug={orgSlug}
                accept={accept}
                maxSizeBytes={maxBytes}
                onUploaded={review}
              />
              {pending ? (
                <p className="text-sm text-muted-foreground" role="status">
                  {t('checking')}
                </p>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSpreadsheet aria-hidden="true" className="size-5" />
                {t('columnsTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto text-sm">
                {columns.map((column) => (
                  <li key={column.key}>
                    <span className="font-mono text-xs font-semibold">{column.key}</span>
                    {column.required ? <span className="text-destructive"> *</span> : null}
                    <span className="block text-muted-foreground">{t(`columns.${column.key}`)}</span>
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" leadingIcon={<Download />} onClick={template}>
                {t('downloadTemplate')}
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
      {step === 'review' && preview ? (
        <div className="flex flex-col gap-4">
          <ImportPreview preview={preview} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button type="button" variant="ghost" leadingIcon={<RotateCcw />} onClick={restart}>
              {t('uploadAnother')}
            </Button>
            <div className="flex flex-col items-stretch gap-1 sm:items-end">
              <Button type="button" loading={pending} disabled={preview.errors > 0 || changes === 0} onClick={commit}>
                {t('commit', { count: changes })}
              </Button>
              {preview.errors > 0 ? (
                <p className="text-xs text-destructive">{t('fixErrors', { count: preview.errors })}</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {step === 'done' && preview ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
            <CheckCircle2 aria-hidden="true" className="size-12 text-success" />
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold">{t('doneTitle')}</h2>
              <p className="text-sm text-muted-foreground">
                {t('doneDescription', { created: preview.creates, updated: preview.updates })}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href={catalogRoutes.products(orgSlug)}>{t('viewProducts')}</Link>
              </Button>
              <Button type="button" variant="outline" onClick={restart}>
                {t('importMore')}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
