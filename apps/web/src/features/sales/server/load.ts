import 'server-only';
import { hasPermission, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { STANDARD_GST_RATES_BP } from '@pravah/tax';
import { tenantQuery, type TenantScope } from '@/server/query';
import { type PickedCustomer } from '@/features/customers/components/customer-picker';
import { loadThrough } from '../common/load';
import { type Loaded } from '../common/pending';
import { type EditorDefaults } from '../model/document-form';
import { toListInvoicesInput, type InvoiceListParams } from '../model/invoice-filters';
import { type InvoicePrintView } from '../model/print-model';
import {
  type CreditNoteView,
  type InvoiceSummaryView,
  type InvoiceView,
  type PageView,
  type PaymentView,
  type QrPayloadView,
} from '../model/types';
import { getSalesGateway } from './gateway';
import { indianStateOptions, type StateOption } from './states';

export interface SalesPermissions {
  readonly view: boolean;
  readonly create: boolean;
  readonly issue: boolean;
  readonly void: boolean;
  readonly recordPayment: boolean;
  readonly manageQuotations: boolean;
  readonly createCustomer: boolean;
}

/** The sales permission keys (the module checks them again, and RLS after it). */
export function salesPermissions(ctx: ActorContext): SalesPermissions {
  return {
    view: hasPermission(ctx, 'invoice.view'),
    create: hasPermission(ctx, 'invoice.create'),
    issue: hasPermission(ctx, 'invoice.issue') || hasPermission(ctx, 'invoice.create'),
    void: hasPermission(ctx, 'invoice.void'),
    recordPayment: hasPermission(ctx, 'payment.record') || hasPermission(ctx, 'invoice.create'),
    manageQuotations: hasPermission(ctx, 'quotation.manage'),
    createCustomer: hasPermission(ctx, 'customer.manage'),
  };
}

export interface EditorSettingsData {
  readonly currency: string;
  /** `null` until the business sets its GST registration state (settings → tax). */
  readonly supplierStateCode: string | null;
  readonly isComposition: boolean;
  readonly rounding: 'line' | 'invoice';
}

export interface EditorPageData {
  readonly settings: EditorSettingsData;
  readonly defaults: EditorDefaults;
  readonly states: readonly StateOption[];
  readonly gstRates: readonly number[];
  readonly permissions: SalesPermissions;
  readonly connected: boolean;
  readonly customer: PickedCustomer | null;
}

async function editorBase(
  { container, actor, ctx }: TenantScope,
  customerId: string | null,
): AsyncResult<Omit<EditorPageData, 'connected'>> {
  const [settings, customer] = await Promise.all([
    container.organizations.queries.getSettings.execute(ctx),
    customerId === null
      ? Promise.resolve(null)
      : container.customers.queries.getCustomer360.execute({ customerId }, ctx),
  ]);
  if (!settings.ok) return settings;
  const tax = settings.value.tax;
  const supplierStateCode = tax.stateCode ?? actor.organization.stateCode;
  const picked =
    customer !== null && customer.ok
      ? {
          id: customer.value.customer.id,
          displayName: customer.value.customer.displayName,
          phone: customer.value.customer.phone,
          email: customer.value.customer.email,
          gstin: customer.value.customer.gstin,
        }
      : null;
  return ok({
    settings: {
      currency: settings.value.locale.currency || actor.organization.currency,
      supplierStateCode,
      isComposition: tax.compositionScheme,
      rounding: tax.roundingMode,
    },
    defaults: {
      placeOfSupplyStateCode: picked?.gstin?.slice(0, 2) ?? supplierStateCode ?? '',
      paymentTermsDays: settings.value.paymentTerms.defaultDueDays,
      terms: settings.value.paymentTerms.notes,
    },
    states: indianStateOptions(),
    gstRates: STANDARD_GST_RATES_BP.map(Number),
    permissions: salesPermissions(ctx),
    customer: picked,
  });
}

/** What a new document editor needs: settings, defaults, GST rates and the preselected customer. */
export function loadEditorPage(orgSlug: string, customerId: string | null): Promise<EditorPageData> {
  return tenantQuery(orgSlug, async (scope) => {
    const [base, sales] = await Promise.all([editorBase(scope, customerId), getSalesGateway()]);
    if (!base.ok) return base;
    return ok({ ...base.value, connected: sales.connected });
  });
}

export interface InvoicesPageData {
  readonly invoices: Loaded<PageView<InvoiceSummaryView>>;
  /** Open invoices for the aging strip (collectible statuses, newest first, capped). */
  readonly open: Loaded<PageView<InvoiceSummaryView>>;
  readonly permissions: SalesPermissions;
  readonly timeZone: string;
}

const OPEN_FOR_AGING = 100;

export function loadInvoicesPage(orgSlug: string, params: InvoiceListParams): Promise<InvoicesPageData> {
  return tenantQuery(orgSlug, async ({ actor, ctx }) => {
    const sales = await getSalesGateway();
    const timeZone = actor.organization.timezone;
    const [invoices, open] = await Promise.all([
      loadThrough(sales, () => sales.listInvoices(toListInvoicesInput(params, timeZone), ctx)),
      loadThrough(sales, () =>
        sales.listInvoices(
          { statuses: ['issued', 'partially_paid', 'overdue'], limit: OPEN_FOR_AGING },
          ctx,
        ),
      ),
    ]);
    if (!invoices.ok) return invoices;
    if (!open.ok) return open;
    return ok({
      invoices: invoices.value,
      open: open.value,
      permissions: salesPermissions(ctx),
      timeZone: actor.organization.timezone,
    });
  });
}

export interface InvoiceDetail {
  readonly invoice: InvoiceView;
  readonly payments: readonly PaymentView[];
  readonly creditNotes: readonly CreditNoteView[];
  readonly qr: QrPayloadView | null;
}

export interface InvoicePageData {
  readonly detail: Loaded<InvoiceDetail>;
  readonly editor: Omit<EditorPageData, 'connected'>;
  readonly permissions: SalesPermissions;
  readonly organization: { readonly name: string; readonly timeZone: string };
}

/** An invoice with its payments, credit notes and QR; drafts also get the editor's settings. */
export function loadInvoicePage(orgSlug: string, invoiceId: string): Promise<InvoicePageData> {
  return tenantQuery(orgSlug, async (scope) => {
    const sales = await getSalesGateway();
    const detail = await loadThrough(sales, async (): AsyncResult<InvoiceDetail> => {
      const [invoice, payments, creditNotes] = await Promise.all([
        sales.getInvoice({ invoiceId }, scope.ctx),
        sales.listInvoicePayments({ invoiceId }, scope.ctx),
        sales.listInvoiceCreditNotes({ invoiceId }, scope.ctx),
      ]);
      if (!invoice.ok) return invoice;
      if (!payments.ok) return payments;
      if (!creditNotes.ok) return creditNotes;
      const qr =
        invoice.value.status === 'draft' ? null : await sales.getQrPayload({ invoiceId }, scope.ctx);
      return ok({
        invoice: invoice.value,
        payments: payments.value,
        creditNotes: creditNotes.value,
        qr: qr !== null && qr.ok ? qr.value : null,
      });
    });
    if (!detail.ok) return detail;
    const customerId =
      detail.value.status === 'ready' ? detail.value.value.invoice.customerId : null;
    const editor = await editorBase(scope, customerId);
    if (!editor.ok) return editor;
    return ok({
      detail: detail.value,
      editor: editor.value,
      permissions: salesPermissions(scope.ctx),
      organization: {
        name: scope.actor.organization.displayName,
        timeZone: scope.actor.organization.timezone,
      },
    });
  });
}

/** The print model for the print view and the PDF route. */
export function loadInvoicePrint(orgSlug: string, invoiceId: string): Promise<Loaded<InvoicePrintView>> {
  return tenantQuery(orgSlug, async ({ ctx }) => {
    const sales = await getSalesGateway();
    return loadThrough(sales, () => sales.getPrintModel({ invoiceId }, ctx));
  });
}

/** For screens that only need to know who may do what. */
export function loadSalesPermissions(orgSlug: string): Promise<SalesPermissions> {
  return tenantQuery(orgSlug, ({ ctx }) => Promise.resolve(ok(salesPermissions(ctx))));
}

