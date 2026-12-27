'use client';

import { type ImportBankStatementOutput } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { FileDropzone } from '@pravah/ui-web/components/file-dropzone';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Stepper } from '@pravah/ui-web/components/stepper';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, FileSpreadsheet } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { formatNumber } from '@/i18n/format';
import {
  guessMapping,
  headerChoices,
  mappingProblems,
  readStatementSample,
  sampleValues,
  STATEMENT_COLUMNS,
  toColumnMapping,
  type ColumnMapping,
  type StatementColumn,
  type StatementSample,
} from '../model/statement-mapping';
import { importBankStatement } from '../server/actions/banking';
import { financePaths } from '../shared/paths';

export interface StatementImportWizardProps {
  readonly orgSlug: string;
  readonly bankAccounts: readonly { readonly id: string; readonly name: string }[];
  readonly defaultBankAccountId: string | null;
}

type Step = 'upload' | 'map' | 'preview' | 'done';
const STEPS: readonly Step[] = ['upload', 'map', 'preview', 'done'];
const NOT_IN_FILE = '__none__';
/** Bank CSV exports run to a few thousand lines; the contract caps content at 5 MB. */
const MAX_FILE_BYTES = 5_000_000;
const PREVIEW_ROWS_SHOWN = 50;

interface LoadedFile {
  readonly name: string;
  readonly content: string;
  readonly sample: StatementSample;
}

/**
 * The statement import wizard: upload a CSV, map its columns (preselected from the bank's header
 * names, with sample values under each choice), preview what the server parsed with duplicates
 * flagged, then commit the new lines.
 */
export function StatementImportWizard({
  orgSlug,
  bankAccounts,
  defaultBankAccountId,
}: StatementImportWizardProps) {
  const t = useTranslations('dashboard.accounting.import');
  const selectId = useId();
  const [step, setStep] = useState<Step>('upload');
  const [bankAccountId, setBankAccountId] = useState(
    defaultBankAccountId ?? bankAccounts[0]?.id ?? '',
  );
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [preview, setPreview] = useState<ImportBankStatementOutput | null>(null);
  const [committed, setCommitted] = useState<ImportBankStatementOutput | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const problems = useMemo(
    () => (file && mapping ? mappingProblems(file.sample, mapping) : []),
    [file, mapping],
  );
  const paths = financePaths(orgSlug).accounting;

  const loadFile = async (accepted: File[]) => {
    const [picked] = accepted;
    if (!picked) return;
    setFileError(null);
    setServerError(null);
    const content = await picked.text();
    const sample = readStatementSample(content);
    if (sample.headers.length === 0 || sample.rowCount === 0) {
      setFileError(t('upload.empty'));
      return;
    }
    setFile({ name: picked.name, content, sample });
    setMapping(guessMapping(sample.headers));
    setStep('map');
  };

  const send = (mode: 'preview' | 'commit') => {
    if (!file || !mapping) return;
    setServerError(null);
    startTransition(async () => {
      const result = await importBankStatement({
        orgSlug,
        input: {
          bankAccountId,
          format: 'csv',
          content: file.content,
          columns: toColumnMapping(mapping),
          mode,
        },
      });
      if (!result.ok) {
        setServerError(result.error.message);
        return;
      }
      if (mode === 'preview') {
        setPreview(result.data);
        setStep('preview');
      } else {
        setCommitted(result.data);
        setStep('done');
      }
    });
  };

  const restart = () => {
    setFile(null);
    setMapping(null);
    setPreview(null);
    setCommitted(null);
    setServerError(null);
    setStep('upload');
  };

  const activeIndex = STEPS.indexOf(step);
  return (
    <div className="grid gap-6">
      <Stepper
        steps={STEPS.map((key, index) => ({
          id: key,
          title: t(`steps.${key}`),
          status: index < activeIndex ? 'complete' : index === activeIndex ? 'current' : 'upcoming',
        }))}
        activeIndex={activeIndex}
        labels={{
          step: (index, total) => t('steps.progress', { index, total }),
          complete: t('steps.complete'),
          current: t('steps.current'),
          error: t('steps.error'),
        }}
      />

      {step === 'upload' ? (
        <section className="grid gap-4" aria-labelledby={`${selectId}-upload`}>
          <h2 id={`${selectId}-upload`} className="text-base font-semibold">
            {t('upload.title')}
          </h2>
          <div className="grid max-w-sm gap-2">
            <Label htmlFor={selectId}>{t('upload.bankAccount')}</Label>
            <SimpleSelect
              id={selectId}
              value={bankAccountId}
              onValueChange={setBankAccountId}
              options={bankAccounts.map((bank) => ({ value: bank.id, label: bank.name }))}
            />
          </div>
          <FileDropzone
            files={[]}
            accept={['.csv', 'text/csv']}
            maxSizeBytes={MAX_FILE_BYTES}
            maxFiles={1}
            onFilesAccepted={(accepted) => void loadFile(accepted)}
            invalid={fileError !== null}
            labels={{
              title: t('upload.dropTitle'),
              hint: t('upload.hint'),
              browse: t('upload.browse'),
              dropHere: t('upload.dropHere'),
              wrongType: t('upload.wrongType'),
              tooLarge: () => t('upload.tooLarge'),
              tooMany: () => t('upload.tooMany'),
              remove: (name) => t('upload.remove', { name }),
            }}
          />
          <p className="text-xs text-muted-foreground">{t('upload.excelLater')}</p>
          {fileError ? (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              <CircleAlert aria-hidden="true" className="size-4" />
              {fileError}
            </p>
          ) : null}
        </section>
      ) : null}

      {step === 'map' && file && mapping ? (
        <section className="grid gap-4" aria-labelledby={`${selectId}-map`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`${selectId}-map`} className="text-base font-semibold">
              {t('map.title')}
            </h2>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              {t('map.fileSummary', {
                name: file.name,
                rows: formatNumber(file.sample.rowCount),
              })}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">{t('map.description')}</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {STATEMENT_COLUMNS.map((column) => (
              <MappingField
                key={column}
                column={column}
                sample={file.sample}
                value={mapping[column]}
                onChange={(header) => setMapping({ ...mapping, [column]: header })}
              />
            ))}
          </div>
          {problems.length > 0 ? (
            <ul role="alert" className="grid gap-1 text-sm text-destructive">
              {problems.map((problem) => (
                <li key={problem} className="flex items-center gap-2">
                  <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                  {t(`map.problems.${problem}`)}
                </li>
              ))}
            </ul>
          ) : null}
          {serverError ? (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" leadingIcon={<ArrowLeft />} onClick={restart}>
              {t('back')}
            </Button>
            <Button
              trailingIcon={<ArrowRight />}
              onClick={() => send('preview')}
              disabled={problems.length > 0 || bankAccountId === ''}
              loading={pending}
            >
              {t('map.preview')}
            </Button>
          </div>
        </section>
      ) : null}

      {step === 'preview' && preview ? (
        <section className="grid gap-4" aria-labelledby={`${selectId}-preview`}>
          <h2 id={`${selectId}-preview`} className="text-base font-semibold">
            {t('preview.title')}
          </h2>
          <p className="text-sm" role="status">
            {t('preview.summary', {
              newRows: preview.newRows,
              duplicates: preview.duplicateRows,
            })}
          </p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('preview.date')}</TableHead>
                  <TableHead>{t('preview.narration')}</TableHead>
                  <TableHead className="text-right">{t('preview.out')}</TableHead>
                  <TableHead className="text-right">{t('preview.in')}</TableHead>
                  <TableHead className="text-right">{t('preview.balance')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('preview.status')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {preview.rows.slice(0, PREVIEW_ROWS_SHOWN).map((row) => (
                  <TableRow key={row.fingerprint} className={row.isDuplicate ? 'opacity-60' : ''}>
                    <TableCell className="whitespace-nowrap tabular-nums">{row.txnDate}</TableCell>
                    <TableCell className="max-w-xs truncate">{row.narration}</TableCell>
                    <TableCell className="text-right">
                      {row.debit.amount === '0' ? null : <MoneyText value={row.debit} />}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.credit.amount === '0' ? null : <MoneyText value={row.credit} />}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.balance ? <MoneyText value={row.balance} /> : null}
                    </TableCell>
                    <TableCell>
                      {row.isDuplicate ? (
                        <Badge variant="secondary">{t('preview.duplicate')}</Badge>
                      ) : (
                        <Badge variant="success">{t('preview.new')}</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {preview.rows.length > PREVIEW_ROWS_SHOWN ? (
            <p className="text-xs text-muted-foreground">
              {t('preview.more', { count: preview.rows.length - PREVIEW_ROWS_SHOWN })}
            </p>
          ) : null}
          {serverError ? (
            <p role="alert" className="text-sm text-destructive">
              {serverError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="ghost" leadingIcon={<ArrowLeft />} onClick={() => setStep('map')}>
              {t('back')}
            </Button>
            <Button
              onClick={() => send('commit')}
              disabled={preview.newRows === 0}
              loading={pending}
            >
              {t('preview.commit', { count: preview.newRows })}
            </Button>
          </div>
        </section>
      ) : null}

      {step === 'done' && committed ? (
        <section className="grid justify-items-start gap-4" role="status">
          <p className="flex items-center gap-2 text-base font-semibold">
            <CircleCheck aria-hidden="true" className="size-5 text-success" />
            {t('done.title', { count: committed.newRows })}
          </p>
          {committed.duplicateRows > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('done.skipped', { count: committed.duplicateRows })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href={paths.reconcile(bankAccountId)}>{t('done.reconcile')}</Link>
            </Button>
            <Button variant="outline" onClick={restart}>
              {t('done.another')}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function MappingField({
  column,
  sample,
  value,
  onChange,
}: {
  readonly column: StatementColumn;
  readonly sample: StatementSample;
  readonly value: string | null;
  readonly onChange: (header: string | null) => void;
}) {
  const t = useTranslations('dashboard.accounting.import.map');
  const id = useId();
  const samples = sampleValues(sample, value);
  return (
    <div className="grid content-start gap-1.5 rounded-lg border border-border p-3">
      <Label htmlFor={id}>{t(`columns.${column}`)}</Label>
      <SimpleSelect
        id={id}
        value={value ?? NOT_IN_FILE}
        onValueChange={(next) => onChange(next === NOT_IN_FILE ? null : next)}
        options={[
          { value: NOT_IN_FILE, label: t('notInFile') },
          ...headerChoices(sample).map((header) => ({ value: header, label: header })),
        ]}
      />
      <p className="truncate text-xs text-muted-foreground" data-testid={`samples-${column}`}>
        {samples.length > 0 ? samples.join(' · ') : t(`hints.${column}`)}
      </p>
    </div>
  );
}
