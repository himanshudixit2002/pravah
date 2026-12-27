'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type MoneyJson } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { type ActionResult } from '@/lib/actions/action-result';
import {
  CustomerPicker,
  stateCodeOf,
  type PickedCustomer,
} from '@/features/customers/components/customer-picker';
import { dashboardBase } from '@/navigation/dashboard';
import { formFieldGuard, inputFieldPath } from '../../common/action-paths';
import { Alert } from '../../common/alert';
import { KEYED_ISSUES, useFormErrorTranslator } from '../../common/form-errors';
import { newIdempotencyKey } from '../../common/idempotency';
import { ModulePendingBanner } from '../../common/module-pending';
import { salesRoutes } from '../../common/routes';
import { useActionErrorMessage } from '../../common/use-action';
import {
  DISCOUNT_KINDS,
  DocumentFormSchema,
  lineKey,
  toDiscountInput,
  toDocumentContentInput,
  toDraftInvoiceInput,
  toPricingLines,
  type DocumentFormValues,
} from '../../model/document-form';
import { type TaxContext } from '../../model/pricing';
import {
  createQuotationAction,
  createSalesOrderAction,
  updateQuotationAction,
} from '../../server/document-actions';
import {
  createDraftInvoiceAction,
  createProformaAction,
  issueInvoiceAction,
  updateDraftInvoiceAction,
} from '../../server/invoice-actions';
import { previewDocumentTaxAction } from '../../server/lookup-actions';
import { catalogSearcher, type ProductSearcher } from '../product-typeahead';
import { useDocumentTotals, type TaxPreviewer } from '../use-document-totals';
import { LineItems } from './line-items';
import { TotalsPanel } from './totals-panel';

export type DocumentKind = 'invoice' | 'proforma' | 'quotation' | 'salesOrder';

export interface EditorSettings {
  readonly currency: string;
  /** The business's GST state (registration); `null` until set, which pauses the GST preview. */
  readonly supplierStateCode: string | null;
  readonly isComposition: boolean;
  readonly rounding: 'line' | 'invoice';
}

export interface StateOption {
  readonly value: string;
  readonly label: string;
}

export interface DocumentEditorProps {
  readonly kind: DocumentKind;
  readonly orgSlug: string;
  readonly settings: EditorSettings;
  readonly initial: DocumentFormValues;
  /** The draft being edited (invoices, quotations); `null` creates a new document. */
  readonly document: { readonly id: string; readonly version: number } | null;
  readonly states: readonly StateOption[];
  readonly gstRates: readonly number[];
  readonly canCreateCustomer: boolean;
  /** False while the sales module is not wired: composing works, saving explains why it cannot. */
  readonly connected: boolean;
  /** Injected in tests; the editor uses the tax preview and catalog search actions otherwise. */
  readonly previewTax?: TaxPreviewer | undefined;
  readonly search?: ProductSearcher | undefined;
}

const FIELDS = [
  'customer',
  'placeOfSupplyStateCode',
  'reverseCharge',
  'paymentTermsDays',
  'validUntil',
  'billDiscountKind',
  'billDiscountValue',
  'notes',
  'terms',
];
const isFormField = formFieldGuard<Path<DocumentFormValues>>(FIELDS, ['lines']);

/**
 * The document editor for invoices, proformas, quotations and sales orders: customer (with inline
 * create), place of supply, lines with catalog search, discounts, notes and terms, and live totals
 * with the GST breakup from the tax module. Issuing uses one idempotency key per attempt and the
 * buttons stay disabled while a request is in flight, so a double click never issues twice.
 */
export function DocumentEditor({
  kind,
  orgSlug,
  settings,
  initial,
  document,
  states,
  gstRates,
  canCreateCustomer,
  connected,
  previewTax,
  search,
}: DocumentEditorProps) {
  const t = useTranslations('dashboard.sales.editor');
  const tError = useFormErrorTranslator();
  const messageFor = useActionErrorMessage();
  const locale = useLocale();
  const router = useRouter();
  const form = useForm<DocumentFormValues>({
    resolver: zodResolver(DocumentFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: initial,
  });
  const sequence = useRef(initial.lines.length + 1);
  const issueKey = useRef<string | null>(null);
  const [submitting, setSubmitting] = useState<'save' | 'issue' | null>(null);

  const searcher = useMemo(() => search ?? catalogSearcher(orgSlug), [search, orgSlug]);
  const previewer = useCallback<TaxPreviewer>(
    (input) => (previewTax ? previewTax(input) : previewDocumentTaxAction({ orgSlug, input })),
    [previewTax, orgSlug],
  );

  const [lines, billKind, billValue, placeOfSupply, reverseCharge] = useWatch({
    control: form.control,
    name: ['lines', 'billDiscountKind', 'billDiscountValue', 'placeOfSupplyStateCode', 'reverseCharge'],
  });
  const pricingLines = useMemo(
    () => toPricingLines(lines, settings.currency),
    [lines, settings.currency],
  );
  const billDiscount = useMemo(
    () => toDiscountInput(billKind, billValue, settings.currency),
    [billKind, billValue, settings.currency],
  );
  const context = useMemo<TaxContext | null>(
    () =>
      /^\d{2}$/.test(placeOfSupply) && settings.supplierStateCode !== null
        ? {
            supplierStateCode: settings.supplierStateCode,
            placeOfSupplyStateCode: placeOfSupply,
            reverseCharge,
            isComposition: settings.isComposition,
            rounding: settings.rounding,
          }
        : null,
    [placeOfSupply, reverseCharge, settings],
  );
  const totals = useDocumentTotals(pricingLines, billDiscount, context, settings.currency, previewer);
  const lineAmounts = useMemo(() => {
    const amounts = new Map<string, MoneyJson>();
    if (totals.kind === 'ready') {
      for (const line of totals.totals.lines) amounts.set(line.key, line.total);
    } else if (totals.kind === 'estimating') {
      for (const line of totals.totals.lines) amounts.set(line.key, line.taxable);
    }
    return amounts;
  }, [totals]);

  const changeCustomer = (
    customer: PickedCustomer | null,
    setValue: (customer: PickedCustomer | null) => void,
  ) => {
    setValue(customer);
    const state = stateCodeOf(customer);
    if (state) form.setValue('placeOfSupplyStateCode', state, { shouldValidate: true });
  };

  /** Puts a failed action's messages on the form. */
  const showFailure = (result: ActionResult<unknown>) => {
    if (result.ok) return;
    applyActionError(
      form.setError,
      { ...result.error, message: messageFor(result.error) },
      { fields: isFormField, mapPath: inputFieldPath },
    );
  };

  const saveInvoice = async (values: DocumentFormValues): Promise<string | null> => {
    const draft = toDraftInvoiceInput(values, settings.currency);
    const result =
      kind === 'proforma'
        ? await createProformaAction({ orgSlug, input: draft })
        : document
          ? await updateDraftInvoiceAction({
              orgSlug,
              input: { ...draft, invoiceId: document.id, expectedVersion: document.version },
            })
          : await createDraftInvoiceAction({ orgSlug, input: draft });
    if (!result.ok) {
      showFailure(result);
      return null;
    }
    return result.data.id;
  };

  const saveQuotation = async (values: DocumentFormValues) => {
    const content = {
      ...toDocumentContentInput(values, settings.currency),
      validUntil: values.validUntil.trim() === '' ? null : values.validUntil.trim(),
    };
    const result = document
      ? await updateQuotationAction({
          orgSlug,
          input: { ...content, quotationId: document.id, expectedVersion: document.version },
        })
      : await createQuotationAction({ orgSlug, input: content });
    if (!result.ok) {
      showFailure(result);
      return;
    }
    toast.success(t('savedQuotation'));
    router.push(salesRoutes.quotation(orgSlug, result.data.id));
  };

  const saveSalesOrder = async (values: DocumentFormValues) => {
    const result = await createSalesOrderAction({
      orgSlug,
      input: toDocumentContentInput(values, settings.currency),
    });
    if (!result.ok) {
      showFailure(result);
      return;
    }
    toast.success(t('savedSalesOrder'));
    router.push(salesRoutes.salesOrder(orgSlug, result.data.id));
  };

  const submit = async (values: DocumentFormValues, issue: boolean) => {
    setSubmitting(issue ? 'issue' : 'save');
    try {
      if (kind === 'quotation') return await saveQuotation(values);
      if (kind === 'salesOrder') return await saveSalesOrder(values);
      const invoiceId = await saveInvoice(values);
      if (invoiceId === null) return;
      if (!issue) {
        toast.success(kind === 'proforma' ? t('savedProforma') : t('savedDraft'));
        router.push(salesRoutes.invoice(orgSlug, invoiceId));
        return;
      }
      // One key per issue attempt: a retry after a lost response reuses it, so the invoice is
      // issued and numbered once.
      issueKey.current ??= newIdempotencyKey('issue');
      const issued = await issueInvoiceAction({
        orgSlug,
        input: { invoiceId, idempotencyKey: issueKey.current },
      });
      if (!issued.ok) {
        showFailure(issued);
        return;
      }
      issueKey.current = null;
      toast.success(t('issued', { number: issued.data.number ?? '' }));
      router.push(salesRoutes.invoice(orgSlug, invoiceId));
    } finally {
      setSubmitting(null);
    }
  };

  const busy = submitting !== null;
  const isInvoice = kind === 'invoice' || kind === 'proforma';
  const saveLabel =
    kind === 'invoice'
      ? t('actions.saveDraft')
      : kind === 'proforma'
        ? t('actions.saveProforma')
        : kind === 'quotation'
          ? t('actions.saveQuotation')
          : t('actions.saveSalesOrder');

  return (
    <Form form={form} onSubmit={(values) => submit(values, false)} className="grid gap-6">
      {connected ? null : <ModulePendingBanner module="sales" />}
      {settings.supplierStateCode === null ? (
        <Alert
          tone="warning"
          action={
            <Button asChild size="sm" variant="outline">
              <Link href={`${dashboardBase(orgSlug)}/settings` as Route}>{t('openSettings')}</Link>
            </Button>
          }
        >
          {t('noSupplierState')}
        </Alert>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('party.title')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <FormField
                control={form.control}
                name="customer"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel htmlFor="document-customer">{t('party.customer')}</FormLabel>
                    <CustomerPicker
                      id="document-customer"
                      orgSlug={orgSlug}
                      value={field.value}
                      onChange={(customer) => changeCustomer(customer, field.onChange)}
                      canCreate={canCreateCustomer}
                      invalid={fieldState.invalid}
                      disabled={busy}
                    />
                    <FormDescription>{t('party.customerHint')}</FormDescription>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="placeOfSupplyStateCode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('party.placeOfSupply')}</FormLabel>
                      <SimpleSelect
                        aria-label={t('party.placeOfSupply')}
                        value={field.value}
                        onValueChange={field.onChange}
                        placeholder={t('party.choosePlace')}
                        disabled={busy}
                        options={states}
                      />
                      <FormDescription>
                        {field.value === settings.supplierStateCode
                          ? t('party.intraStateHint')
                          : t('party.interStateHint')}
                      </FormDescription>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
                {isInvoice ? (
                  <FormField
                    control={form.control}
                    name="paymentTermsDays"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('party.paymentTerms')}</FormLabel>
                        <FormControl>
                          <Input {...field} inputMode="numeric" maxLength={3} disabled={busy} />
                        </FormControl>
                        <FormDescription>{t('party.paymentTermsHint')}</FormDescription>
                        <FormMessage t={tError} />
                      </FormItem>
                    )}
                  />
                ) : kind === 'quotation' ? (
                  <FormField
                    control={form.control}
                    name="validUntil"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('party.validUntil')}</FormLabel>
                        <FormControl>
                          <Input {...field} type="date" disabled={busy} />
                        </FormControl>
                        <FormMessage t={tError} />
                      </FormItem>
                    )}
                  />
                ) : null}
              </div>
              <FormField
                control={form.control}
                name="reverseCharge"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border border-border p-3">
                    <div className="grid gap-1">
                      <FormLabel>{t('party.reverseCharge')}</FormLabel>
                      <FormDescription>{t('party.reverseChargeHint')}</FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} disabled={busy} />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>
          <LineItems
            currency={settings.currency}
            gstRates={gstRates}
            search={searcher}
            lineAmounts={lineAmounts}
            issues={totals.kind === 'invalid' ? totals.issues : []}
            nextKey={() => {
              sequence.current += 1;
              return lineKey(sequence.current);
            }}
            disabled={busy}
          />
          <Card>
            <CardHeader>
              <CardTitle>{t('extras.title')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <FormField
                  control={form.control}
                  name="billDiscountKind"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('extras.billDiscount')}</FormLabel>
                      <SimpleSelect
                        aria-label={t('extras.billDiscount')}
                        value={field.value}
                        disabled={busy}
                        className="w-36"
                        onValueChange={(value) => {
                          field.onChange(value);
                          form.setValue('billDiscountValue', '');
                        }}
                        options={DISCOUNT_KINDS.map((option) => ({
                          value: option,
                          label: t(`lines.discountKinds.${option}`),
                        }))}
                      />
                    </FormItem>
                  )}
                />
                {billKind === 'percent' ? (
                  <FormField
                    control={form.control}
                    name="billDiscountValue"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <Input
                            {...field}
                            aria-label={t('extras.billDiscountPercent')}
                            inputMode="decimal"
                            className="w-28 tabular-nums"
                            placeholder="%"
                            disabled={busy}
                          />
                        </FormControl>
                        <FormMessage t={tError} />
                      </FormItem>
                    )}
                  />
                ) : null}
                {billKind === 'flat' ? (
                  <FormField
                    control={form.control}
                    name="billDiscountValue"
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <MoneyInput
                            aria-label={t('extras.billDiscountAmount')}
                            value={field.value === '' ? null : field.value}
                            onValueChange={(minor) => field.onChange(minor ?? '')}
                            currency={settings.currency}
                            locale={locale}
                            className="w-40"
                            disabled={busy}
                          />
                        </FormControl>
                        <FormMessage t={tError} />
                      </FormItem>
                    )}
                  />
                ) : null}
              </div>
              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('extras.notes')}</FormLabel>
                    <FormControl>
                      <Textarea {...field} rows={2} maxLength={2000} disabled={busy} />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="terms"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('extras.terms')}</FormLabel>
                    <FormControl>
                      <Textarea {...field} rows={3} maxLength={4000} disabled={busy} />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>
        </div>
        <div className="lg:sticky lg:top-20 lg:self-start">
          <TotalsPanel
            state={totals}
            footer={
              <div className="grid gap-2 pt-2">
                <FormRootMessage />
                {kind === 'invoice' ? (
                  <Button
                    type="button"
                    loading={submitting === 'issue'}
                    disabled={!connected || busy}
                    onClick={form.handleSubmit((values) => submit(values, true))}
                  >
                    {t('actions.saveAndIssue')}
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  variant={kind === 'invoice' ? 'outline' : 'default'}
                  loading={submitting === 'save'}
                  disabled={!connected || busy}
                >
                  {saveLabel}
                </Button>
                <p className="text-xs text-muted-foreground">{t('actions.previewNote')}</p>
              </div>
            }
          />
        </div>
      </div>
    </Form>
  );
}
