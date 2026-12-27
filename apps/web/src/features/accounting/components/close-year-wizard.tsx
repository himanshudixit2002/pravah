'use client';

import { type CloseFiscalYearOutput, type FiscalYearDto } from '@pravah/accounting';
import { type MoneyJson } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Label } from '@pravah/ui-web/components/label';
import { Stepper } from '@pravah/ui-web/components/stepper';
import { CalendarCheck, CircleAlert, CircleCheck } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { MoneyText } from '@/components/money-text';
import { closeFiscalYear } from '../server/actions/periods';
import { financePaths } from '../shared/paths';
import { useActionRunner } from '../shared/use-action';

/** What the wizard checks before closing a year (computed by the periods page). */
export interface CloseYearReview {
  readonly openPeriods: number;
  readonly pendingApprovals: number;
  readonly draftJournals: number;
  readonly unmatchedLines: number;
  readonly netProfit: MoneyJson;
  /** An earlier fiscal year is still open: years close in order. */
  readonly earlierYearOpen: boolean;
}

type Step = 'review' | 'confirm' | 'done';

/**
 * Year-end close in three steps: review what is still open, confirm the transfer of the year's
 * profit or loss into retained earnings, then see the closing journal and the next year.
 */
export function CloseYearWizard({
  orgSlug,
  fiscalYear,
  review,
}: {
  readonly orgSlug: string;
  readonly fiscalYear: FiscalYearDto;
  readonly review: CloseYearReview;
}) {
  const t = useTranslations('dashboard.accounting.closeYear');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>('review');
  const [acknowledged, setAcknowledged] = useState(false);
  const [result, setResult] = useState<CloseFiscalYearOutput | null>(null);
  const { pending, run } = useActionRunner();
  const checks = [
    {
      key: 'earlierYear',
      ok: !review.earlierYearOpen,
      blocking: true,
      text: review.earlierYearOpen ? t('checks.earlierYear.problem') : t('checks.earlierYear.ok'),
    },
    {
      key: 'approvals',
      ok: review.pendingApprovals === 0,
      blocking: false,
      text:
        review.pendingApprovals === 0
          ? t('checks.approvals.ok')
          : t('checks.approvals.problem', { count: review.pendingApprovals }),
    },
    {
      key: 'drafts',
      ok: review.draftJournals === 0,
      blocking: false,
      text:
        review.draftJournals === 0
          ? t('checks.drafts.ok')
          : t('checks.drafts.problem', { count: review.draftJournals }),
    },
    {
      key: 'unmatched',
      ok: review.unmatchedLines === 0,
      blocking: false,
      text:
        review.unmatchedLines === 0
          ? t('checks.unmatched.ok')
          : t('checks.unmatched.problem', { count: review.unmatchedLines }),
    },
    {
      key: 'openPeriods',
      ok: review.openPeriods === 0,
      blocking: false,
      text:
        review.openPeriods === 0
          ? t('checks.openPeriods.ok')
          : t('checks.openPeriods.problem', { count: review.openPeriods }),
    },
  ];
  const blocked = review.earlierYearOpen;
  const steps: readonly Step[] = ['review', 'confirm', 'done'];

  return (
    <>
      <Button variant="outline" leadingIcon={<CalendarCheck />} onClick={() => setOpen(true)}>
        {t('open')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setStep('review');
            setAcknowledged(false);
          }
        }}
      >
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{t('title', { label: fiscalYear.label })}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <Stepper
            steps={steps.map((key, index) => ({
              id: key,
              title: t(`steps.${key}`),
              status:
                index < steps.indexOf(step) ? 'complete' : key === step ? 'current' : 'upcoming',
            }))}
            activeIndex={steps.indexOf(step)}
          />
          {step === 'review' ? (
            <ul className="grid gap-2">
              {checks.map((check) => (
                <li key={check.key} className="flex items-start gap-2 text-sm">
                  {check.ok ? (
                    <CircleCheck aria-hidden="true" className="mt-0.5 size-4 text-success" />
                  ) : (
                    <CircleAlert
                      aria-hidden="true"
                      className={
                        check.blocking
                          ? 'mt-0.5 size-4 text-destructive'
                          : 'mt-0.5 size-4 text-warning'
                      }
                    />
                  )}
                  <span>{check.text}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {step === 'confirm' ? (
            <div className="grid gap-4">
              <div className="rounded-lg border border-border p-4">
                <p className="text-sm text-muted-foreground">{t('netResult')}</p>
                <MoneyText value={review.netProfit} signed emphasis="hero" />
                <p className="mt-2 text-sm">{t('transferExplained')}</p>
              </div>
              <div className="flex items-start gap-2">
                <Checkbox
                  id={`${id}-ack`}
                  checked={acknowledged}
                  onCheckedChange={(checked) => setAcknowledged(checked === true)}
                />
                <Label htmlFor={`${id}-ack`} className="font-normal">
                  {t('acknowledge')}
                </Label>
              </div>
            </div>
          ) : null}
          {step === 'done' && result ? (
            <div className="grid gap-3 text-sm" role="status">
              <p className="flex items-center gap-2 font-medium">
                <CircleCheck aria-hidden="true" className="size-4 text-success" />
                {t('closed', { label: result.fiscalYear.label })}
              </p>
              {result.closingJournal ? (
                <Link
                  className="text-primary underline-offset-4 hover:underline"
                  href={financePaths(orgSlug).accounting.journal(result.closingJournal.id)}
                >
                  {t('closingJournal', { number: result.closingJournal.number ?? '' })}
                </Link>
              ) : (
                <p>{t('nothingToClose')}</p>
              )}
              <p>{t('nextYear', { label: result.nextFiscalYear.label })}</p>
            </div>
          ) : null}
          <DialogFooter>
            {step === 'review' ? (
              <Button onClick={() => setStep('confirm')} disabled={blocked}>
                {t('continue')}
              </Button>
            ) : null}
            {step === 'confirm' ? (
              <>
                <Button variant="ghost" onClick={() => setStep('review')}>
                  {t('back')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={!acknowledged}
                  loading={pending}
                  onClick={() =>
                    run(
                      () => closeFiscalYear({ orgSlug, input: { fiscalYearId: fiscalYear.id } }),
                      {
                        onSuccess: (output) => {
                          setResult(output);
                          setStep('done');
                        },
                      },
                    )
                  }
                >
                  {t('confirm')}
                </Button>
              </>
            ) : null}
            {step === 'done' ? <Button onClick={() => setOpen(false)}>{t('finish')}</Button> : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
