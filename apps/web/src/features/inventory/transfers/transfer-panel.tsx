'use client';

import type { TransferDto } from '@pravah/inventory';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Stepper } from '@pravah/ui-web/components/stepper';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { ArrowRight, PackageCheck, Send, XCircle } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { compareQuantities, formatQuantity } from '@/features/catalog/shared/quantity';
import type { ActionResult } from '@/lib/actions/action-result';
import { cancelTransferAction, dispatchTransferAction, receiveTransferAction } from '../server/actions';
import type { ItemName, Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';
import {
  TRANSFER_STEPS,
  activeStep,
  outstandingQuantities,
  receiptLines,
  stepStates,
  transferActions,
} from './transfer-steps';

export interface TransferPanelProps {
  readonly orgSlug: string;
  readonly transfer: TransferDto;
  readonly locations: readonly Location[];
  readonly names: Readonly<Record<string, ItemName>>;
  readonly canTransfer: boolean;
  readonly timeZone: string;
  /** Called with the transfer after a successful dispatch, receipt or cancellation. */
  readonly onChanged?: ((transfer: TransferDto) => void) | undefined;
}

const STATUS_BADGE = { draft: 'secondary', dispatched: 'info', received: 'success', cancelled: 'outline' } as const;

/**
 * One transfer: where it goes, its progress (created → in transit → received), its lines with
 * what has arrived, and the next step: dispatch a draft, receive all or part of what is in
 * transit, or cancel.
 */
export function TransferPanel({ orgSlug, transfer, locations, names, canTransfer, timeZone, onChanged }: TransferPanelProps) {
  const t = useTranslations('dashboard.inventory.transfers');
  const format = useFormatter();
  const locale = useLocale();
  const errors = useInventoryErrors();
  const [pending, startTransition] = useTransition();
  const [receiving, setReceiving] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>(() => outstandingQuantities(transfer));
  const [receiptError, setReceiptError] = useState<{ code: string; lineId: string | null } | null>(null);
  const [confirm, setConfirm] = useState<'dispatch' | 'cancel' | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const states = stepStates(transfer);
  const actions = transferActions(transfer, canTransfer);
  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';

  const finish = (result: ActionResult<TransferDto>, success: string) => {
    if (!result.ok) {
      toast.error(errors.message(result.error));
      return false;
    }
    toast.success(success);
    onChanged?.(result.data);
    return true;
  };

  const dispatch = async () => {
    const result = await dispatchTransferAction({ orgSlug, transferId: transfer.id, expectedVersion: transfer.version });
    if (finish(result, t('dispatched', { number: transfer.number }))) setConfirm(null);
  };

  const cancel = async () => {
    const reason = cancelReason.trim();
    const result = await cancelTransferAction({
      orgSlug,
      transferId: transfer.id,
      expectedVersion: transfer.version,
      ...(reason === '' ? {} : { reason }),
    });
    if (finish(result, t('cancelled', { number: transfer.number }))) setConfirm(null);
  };

  const receive = () => {
    const check = receiptLines(transfer, quantities);
    if (!check.ok) {
      setReceiptError({ code: check.code, lineId: check.lineId });
      return;
    }
    setReceiptError(null);
    startTransition(async () => {
      const result = await receiveTransferAction({
        orgSlug,
        transferId: transfer.id,
        receiptId: crypto.randomUUID(),
        expectedVersion: transfer.version,
        lines: check.lines,
      });
      if (finish(result, t('received', { number: transfer.number }))) setReceiving(false);
    });
  };

  const receiptMessage =
    receiptError === null
      ? null
      : receiptError.code === 'INVENTORY_TRANSFER_OVER_RECEIPT'
        ? (errors.text(receiptError.code) ?? t('overReceipt'))
        : receiptError.code === 'NOTHING_TO_RECEIVE'
          ? t('nothingToReceive')
          : t('invalidQuantity');

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{locationName(transfer.fromLocationId)}</span>
        <ArrowRight aria-label={t('to')} className="size-4 text-muted-foreground" />
        <span className="font-medium">{locationName(transfer.toLocationId)}</span>
        <Badge variant={STATUS_BADGE[transfer.status]} size="sm" className="ml-auto">
          {t(`status.${transfer.status}`)}
        </Badge>
        {transfer.isPartiallyReceived && transfer.status === 'dispatched' ? (
          <Badge variant="warning" size="sm">
            {t('partlyReceived')}
          </Badge>
        ) : null}
      </div>
      <Stepper
        activeIndex={activeStep(states)}
        steps={TRANSFER_STEPS.map((step) => ({
          id: step,
          title: t(`steps.${step}`),
          status: states[step],
          description:
            step === 'inTransit' && transfer.dispatchedAt
              ? format.dateTime(new Date(transfer.dispatchedAt), { dateStyle: 'medium', timeZone })
              : step === 'received' && transfer.receivedAt
                ? format.dateTime(new Date(transfer.receivedAt), { dateStyle: 'medium', timeZone })
                : undefined,
        }))}
        labels={{
          step: (index, total) => t('stepOf', { index, total }),
          complete: t('stepComplete'),
          current: t('stepCurrent'),
          error: t('stepCancelled'),
        }}
      />
      <table className="w-full text-sm">
        <caption className="sr-only">{t('linesCaption', { number: transfer.number })}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            <th scope="col" className="py-2 pr-2">{t('columns.item')}</th>
            <th scope="col" className="py-2 pr-2 text-right">{t('columns.sent')}</th>
            <th scope="col" className="py-2 pr-2 text-right">{t('columns.received')}</th>
            <th scope="col" className="py-2 text-right">{receiving ? t('columns.receiveNow') : t('columns.inTransit')}</th>
          </tr>
        </thead>
        <tbody>
          {transfer.lines.map((line) => {
            const item = names[line.variantId];
            const invalid = receiptError?.lineId === line.id;
            return (
              <tr key={line.id} className="border-b border-border last:border-0">
                <td className="py-2 pr-2">
                  <p className="font-medium">{item?.name ?? t('unknownItem')}</p>
                  {item?.sku ? <p className="text-xs text-muted-foreground">{item.sku}</p> : null}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums">{formatQuantity(line.quantity, locale)} {line.unit}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{formatQuantity(line.received, locale)}</td>
                <td className="py-2 text-right tabular-nums">
                  {receiving ? (
                    <Input
                      size="sm"
                      inputMode="decimal"
                      className="ml-auto w-24 text-right"
                      value={quantities[line.id] ?? ''}
                      invalid={invalid}
                      aria-label={t('receiveQuantity', { name: item?.name ?? t('unknownItem') })}
                      disabled={compareQuantities(line.outstanding, '0') === 0}
                      onChange={(event) => setQuantities((current) => ({ ...current, [line.id]: event.target.value }))}
                    />
                  ) : (
                    formatQuantity(line.outstanding, locale)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {transfer.notes ? <p className="text-sm text-muted-foreground">{transfer.notes}</p> : null}
      {transfer.cancelReason ? <p className="text-sm text-muted-foreground">{t('cancelReasonShown', { reason: transfer.cancelReason })}</p> : null}
      {receiptMessage ? (
        <p role="alert" className="text-sm text-destructive">
          {receiptMessage}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {actions.cancel ? (
          <Button type="button" variant="ghost" leadingIcon={<XCircle />} onClick={() => setConfirm('cancel')}>
            {t('cancel')}
          </Button>
        ) : null}
        {actions.dispatch ? (
          <Button type="button" leadingIcon={<Send />} onClick={() => setConfirm('dispatch')}>
            {t('dispatch')}
          </Button>
        ) : null}
        {actions.receive && !receiving ? (
          <Button type="button" leadingIcon={<PackageCheck />} onClick={() => setReceiving(true)}>
            {t('receive')}
          </Button>
        ) : null}
        {receiving ? (
          <>
            <Button type="button" variant="outline" onClick={() => setReceiving(false)}>
              {t('back')}
            </Button>
            <Button type="button" loading={pending} onClick={receive}>
              {t('confirmReceipt')}
            </Button>
          </>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirm === 'dispatch'}
        onOpenChange={(open) => setConfirm(open ? 'dispatch' : null)}
        title={t('dispatchTitle', { number: transfer.number })}
        description={t('dispatchDescription')}
        confirmLabel={t('dispatch')}
        onConfirm={dispatch}
      />
      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(open) => setConfirm(open ? 'cancel' : null)}
        title={t('cancelTitle', { number: transfer.number })}
        description={
          <span className="flex flex-col gap-3">
            <span>{transfer.status === 'dispatched' ? t('cancelDispatched') : t('cancelDraft')}</span>
            <Textarea
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder={t('cancelReason')}
              aria-label={t('cancelReason')}
              rows={2}
              maxLength={500}
            />
          </span>
        }
        confirmLabel={t('cancelConfirm')}
        destructive
        onConfirm={cancel}
      />
    </div>
  );
}
