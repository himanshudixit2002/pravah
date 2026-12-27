import {
  asId,
  err,
  ok,
  type AsyncResult,
  type DomainError,
  type IdGenerator,
  type OrganizationId,
} from '@pravah/kernel';
import { type Order } from '../../domain/order';
import {
  type CreditNoteOutcome,
  type InvoiceOutcome,
  type InvoiceSourceLookup,
  type OrderInvoicing,
} from '../../domain/ports';
import { type ReturnRequest } from '../../domain/return-request';
import { type InvoiceId, type OrderId } from '../../domain/types';

/**
 * Sales stand-in: one invoice per order, one credit note per return or cancellation (all
 * idempotent), and the invoice → order lookup the `InvoiceIssued` handler needs. Invoices issue
 * the stock unless the delivery already did, as `sales_issue_invoice` would.
 */
export class MockOrderInvoicing implements OrderInvoicing, InvoiceSourceLookup {
  readonly invoices = new Map<string, { invoiceId: InvoiceId; issuedStock: boolean }>();
  readonly creditNotes = new Map<string, CreditNoteOutcome>();
  private readonly orderOfInvoice = new Map<string, OrderId>();
  private failure: DomainError | null = null;

  constructor(private readonly ids: IdGenerator) {}

  failNext(error: DomainError): void {
    this.failure = error;
  }

  /** Records an invoice raised elsewhere (sales' own handler) for `orderOf`. */
  registerInvoice(orderId: OrderId, invoiceId: InvoiceId): void {
    this.orderOfInvoice.set(invoiceId, orderId);
  }

  invoiceOrder(
    order: Order,
    options: { readonly stockAlreadyIssued: boolean },
  ): AsyncResult<InvoiceOutcome> {
    const failed = this.takeFailure();
    if (failed !== null) return Promise.resolve(err(failed));
    const existing = this.invoices.get(order.id);
    if (existing !== undefined) return Promise.resolve(ok(existing));
    const created = {
      invoiceId: this.ids.next<'InvoiceId'>(),
      issuedStock: !options.stockAlreadyIssued,
    };
    this.invoices.set(order.id, created);
    this.orderOfInvoice.set(created.invoiceId, order.id);
    return Promise.resolve(ok(created));
  }

  creditReturn(_order: Order, request: ReturnRequest): AsyncResult<CreditNoteOutcome> {
    return this.credit(`return:${request.id}`, false);
  }

  creditCancellation(order: Order): AsyncResult<CreditNoteOutcome> {
    return this.credit(`cancel:${order.id}`, order.props.stockIssuedBy === 'invoice');
  }

  orderOf(_organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<OrderId | null> {
    return Promise.resolve(ok(this.orderOfInvoice.get(invoiceId) ?? null));
  }

  private credit(key: string, returnedStock: boolean): AsyncResult<CreditNoteOutcome> {
    const failed = this.takeFailure();
    if (failed !== null) return Promise.resolve(err(failed));
    const existing = this.creditNotes.get(key);
    if (existing !== undefined) return Promise.resolve(ok(existing));
    const created = { creditNoteId: asId<'CreditNoteId'>(this.ids.next()), returnedStock };
    this.creditNotes.set(key, created);
    return Promise.resolve(ok(created));
  }

  private takeFailure(): DomainError | null {
    const failure = this.failure;
    this.failure = null;
    return failure;
  }
}
