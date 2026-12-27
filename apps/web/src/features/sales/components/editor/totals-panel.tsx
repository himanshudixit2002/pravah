'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Separator } from '@pravah/ui-web/components/separator';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { MoneyText } from '@/components/money-text';
import { Alert } from '../../common/alert';
import { type DocumentTotalsPreview } from '../../model/pricing';
import { type TotalsState } from '../use-document-totals';

function Line({
  label,
  children,
  strong = false,
}: {
  readonly label: ReactNode;
  readonly children: ReactNode;
  readonly strong?: boolean;
}) {
  return (
    <div className={strong ? 'flex items-baseline justify-between gap-3 text-base font-semibold' : 'flex items-baseline justify-between gap-3 text-sm'}>
      <dt className={strong ? undefined : 'text-muted-foreground'}>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** GST breakup rows, labelled "CGST 9%", "SGST 9%", "IGST 18%", "Cess 12%". */
function Breakup({ totals }: { readonly totals: DocumentTotalsPreview }) {
  const t = useTranslations('dashboard.sales.editor.totals');
  return (
    <>
      {totals.breakup
        .filter((row) => row.taxType !== 'NONE' && BigInt(row.taxAmount.amount) !== 0n)
        .map((row) => (
          <Line
            key={`${row.taxType}-${row.rateBasisPoints}`}
            label={t('taxRow', { tax: row.taxType === 'CESS' ? t('cess') : row.taxType, rate: row.ratePercent })}
          >
            <MoneyText value={row.taxAmount} />
          </Line>
        ))}
    </>
  );
}

/**
 * The document's live totals: subtotal, discounts, taxable value, the GST breakup from the tax
 * module, round-off, the grand total and the amount in words. While the GST preview is on its way
 * the pre-tax figures show with an "estimating" note, never a stale grand total.
 */
export function TotalsPanel({
  state,
  title,
  footer,
}: {
  readonly state: TotalsState;
  readonly title?: string | undefined;
  readonly footer?: ReactNode;
}) {
  const t = useTranslations('dashboard.sales.editor.totals');
  const tLines = useTranslations('dashboard.sales.editor.lines');
  return (
    <Card aria-live="polite" aria-busy={state.kind === 'estimating' && state.error === null}>
      <CardHeader>
        <CardTitle>{title ?? t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {state.kind === 'empty' ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : state.kind === 'invalid' ? (
          <Alert tone="warning">
            {state.issues.some((issue) => issue.key === null)
              ? tLines('issues.BILL_DISCOUNT_EXCEEDS')
              : t('invalid')}
          </Alert>
        ) : (
          <>
            <dl className="grid gap-2">
              <Line label={t('subtotal')}>
                <MoneyText value={state.totals.subtotal} />
              </Line>
              {BigInt(state.totals.discountTotal.amount) > 0n ? (
                <Line label={t('discount')}>
                  <MoneyText value={{ ...state.totals.discountTotal, amount: `-${state.totals.discountTotal.amount}` }} />
                </Line>
              ) : null}
              <Line label={t('taxable')}>
                <MoneyText value={state.totals.taxableTotal} />
              </Line>
              {state.kind === 'ready' ? <Breakup totals={state.totals} /> : null}
              {state.kind === 'ready' && BigInt(state.totals.roundOff.amount) !== 0n ? (
                <Line label={t('roundOff')}>
                  <MoneyText value={state.totals.roundOff} signed />
                </Line>
              ) : null}
            </dl>
            <Separator />
            <dl>
              <Line label={t('grandTotal')} strong>
                {state.kind === 'ready' ? (
                  <MoneyText value={state.totals.grandTotal} emphasis="strong" />
                ) : (
                  <span className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
                    {state.error === null ? <Spinner size="sm" /> : null}
                    {t('estimating')}
                  </span>
                )}
              </Line>
            </dl>
            {state.kind === 'ready' && state.totals.amountInWords ? (
              <p className="text-xs text-muted-foreground">{state.totals.amountInWords}</p>
            ) : null}
            {state.kind === 'ready' ? (
              <p className="text-xs text-muted-foreground">
                {state.totals.documentKind === 'bill_of_supply'
                  ? t('billOfSupply')
                  : state.totals.isInterState
                    ? t('interState')
                    : t('intraState')}
              </p>
            ) : null}
            {state.kind === 'estimating' && state.error !== null ? (
              <Alert tone="warning">{t('taxFailed', { reason: state.error })}</Alert>
            ) : null}
          </>
        )}
        {footer}
      </CardContent>
    </Card>
  );
}
