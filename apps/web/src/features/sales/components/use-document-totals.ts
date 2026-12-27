'use client';

import { type TaxInputDto, type TaxResultDto } from '@pravah/tax';
import { useEffect, useMemo, useState } from 'react';
import { type ActionResult } from '@/lib/actions/action-result';
import {
  prepareLines,
  toTaxPreviewInput,
  totalsFromPreview,
  totalsWithoutTax,
  type DiscountInput,
  type DocumentTotalsPreview,
  type PricingIssue,
  type PricingLine,
  type TaxContext,
} from '../model/pricing';

/** Calls the tax module's preview (the editor passes the Server Action; tests pass a fake). */
export type TaxPreviewer = (input: TaxInputDto) => Promise<ActionResult<TaxResultDto>>;

export type TotalsState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid'; readonly issues: readonly PricingIssue[] }
  /** Pre-tax amounts are final; tax is on its way (or failed: `error`). */
  | {
      readonly kind: 'estimating';
      readonly totals: DocumentTotalsPreview;
      readonly error: string | null;
    }
  | { readonly kind: 'ready'; readonly totals: DocumentTotalsPreview };

const PREVIEW_DEBOUNCE_MS = 300;
const NO_EXTRA_DISCOUNTS: readonly DiscountInput[] = [];

interface PreviewResult {
  readonly key: string;
  readonly result: ActionResult<TaxResultDto>;
}

/**
 * Live totals for a document being composed. The pre-tax pass (gross, discounts, bill discount
 * shares) runs on every keystroke in `Money`; the GST pass goes to the tax module, debounced, and
 * a result is used only while it still matches the document (no stale totals after typing on).
 */
export function useDocumentTotals(
  lines: readonly PricingLine[],
  billDiscount: DiscountInput | null,
  context: TaxContext | null,
  currency: string,
  previewTax: TaxPreviewer,
  extraDiscounts: readonly DiscountInput[] = NO_EXTRA_DISCOUNTS,
): TotalsState {
  const prepared = useMemo(
    () =>
      prepareLines(
        lines,
        billDiscount,
        currency,
        extraDiscounts.flatMap((discount) => (discount.kind === 'flat' ? [discount.amount] : [])),
      ),
    [lines, billDiscount, currency, extraDiscounts],
  );
  const request = useMemo(
    () =>
      prepared.ok && prepared.lines.length > 0 && context !== null
        ? toTaxPreviewInput(lines, prepared.lines, context)
        : null,
    [prepared, lines, context],
  );
  const requestKey = request === null ? null : JSON.stringify(request);
  const [preview, setPreview] = useState<PreviewResult | null>(null);

  // Keyed on the serialised request, so re-renders with equal content never re-request.
  useEffect(() => {
    if (requestKey === null) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const input: TaxInputDto = JSON.parse(requestKey);
      const result = await previewTax(input);
      if (!cancelled) setPreview({ key: requestKey, result });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [requestKey, previewTax]);

  if (!prepared.ok) return { kind: 'invalid', issues: prepared.issues };
  if (prepared.lines.length === 0) return { kind: 'empty' };
  const current = preview !== null && preview.key === requestKey ? preview.result : null;
  if (current === null) return { kind: 'estimating', totals: totalsWithoutTax(prepared), error: null };
  if (!current.ok) {
    return { kind: 'estimating', totals: totalsWithoutTax(prepared), error: current.error.message };
  }
  return { kind: 'ready', totals: totalsFromPreview(prepared, current.data) };
}
