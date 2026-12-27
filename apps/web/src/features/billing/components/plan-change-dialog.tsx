'use client';

import type { PlanChangePreviewDto } from '@pravah/billing-plans';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState, useTransition } from 'react';
import { MoneyText } from '@/components/money-text';
import { formatDate } from '@/i18n/format';
import { changePlan, previewPlanChange } from '../actions';

export interface PlanChangeTarget {
  readonly code: string;
  readonly name: string;
}

export interface PlanChangeDialogProps {
  readonly orgSlug: string;
  /** The plan being chosen, or null when the dialog is closed. */
  readonly target: PlanChangeTarget | null;
  readonly currentPlanName: string;
  readonly subscriptionVersion: number;
  readonly timeZone: string;
  readonly onClose: () => void;
}

type Preview =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly preview: PlanChangePreviewDto }
  | { readonly state: 'failed'; readonly message: string };

function ProrationBreakdown({ preview }: { readonly preview: PlanChangePreviewDto }) {
  const t = useTranslations('dashboard.company.billing.change');
  const { proration, dueNow } = preview;
  if (!proration) return null;
  return (
    <dl className="grid gap-2 rounded-lg border border-border p-4 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">
          {t('days', { remaining: proration.remainingDays, total: proration.totalDays })}
        </dt>
      </div>
      <div className="flex justify-between gap-4">
        <dt>{t('charge')}</dt>
        <dd className="tabular-nums">
          <MoneyText value={proration.charge} />
        </dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt>{t('credit')}</dt>
        <dd className="tabular-nums">
          −<MoneyText value={proration.credit} />
        </dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt>{t('net')}</dt>
        <dd className="tabular-nums">
          <MoneyText value={proration.net} />
        </dd>
      </div>
      {dueNow ? (
        <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
          <dt>{t('dueNow')}</dt>
          <dd className="tabular-nums">
            <MoneyText value={dueNow} emphasis="strong" />
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

interface BodyProps extends Omit<PlanChangeDialogProps, 'target'> {
  readonly target: PlanChangeTarget;
}

/** Remounted per target (keyed), so every open starts from a fresh preview. */
function PlanChangeBody({
  orgSlug,
  target,
  currentPlanName,
  subscriptionVersion,
  timeZone,
  onClose,
}: BodyProps) {
  const t = useTranslations('dashboard.company.billing.change');
  const tActions = useTranslations('common.actions');
  const locale = useLocale();
  const [preview, setPreview] = useState<Preview>({ state: 'loading' });
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let current = true;
    void previewPlanChange({ orgSlug, planCode: target.code }).then((result) => {
      if (!current) return;
      setPreview(
        result.ok
          ? { state: 'ready', preview: result.data }
          : { state: 'failed', message: result.error.message },
      );
    });
    return () => {
      current = false;
    };
  }, [orgSlug, target.code]);

  const confirm = () =>
    startTransition(async () => {
      const result = await changePlan({
        orgSlug,
        planCode: target.code,
        expectedVersion: subscriptionVersion,
      });
      if (result.ok) {
        toast.success(t(`done.${result.data.kind}`, { plan: target.name }));
        onClose();
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title', { plan: target.name })}</DialogTitle>
        <DialogDescription>
          {preview.state === 'ready'
            ? t(`summary.${preview.preview.kind}`, {
                plan: target.name,
                current: currentPlanName,
                date: formatDate(preview.preview.effectiveAt, { locale, timeZone }),
              })
            : t('loading')}
        </DialogDescription>
      </DialogHeader>
      {preview.state === 'loading' ? (
        <div className="grid gap-2" aria-busy="true">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : preview.state === 'failed' ? (
        <p role="alert" className="text-sm text-destructive">
          {preview.message}
        </p>
      ) : (
        <ProrationBreakdown preview={preview.preview} />
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={pending}>
          {tActions('cancel')}
        </Button>
        <Button loading={pending} disabled={preview.state !== 'ready'} onClick={confirm}>
          {preview.state === 'ready' ? t(`confirm.${preview.preview.kind}`) : tActions('confirm')}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Confirms a plan change after showing what it does: an upgrade starts now and charges the
 * prorated difference (GST included in "due now"); a downgrade is scheduled for the period end.
 */
export function PlanChangeDialog({ target, onClose, ...props }: PlanChangeDialogProps) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        {target ? (
          <PlanChangeBody key={target.code} target={target} onClose={onClose} {...props} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
