import { ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { type BillingInvoiceId, type InvoiceId } from '../../domain/ids';
import {
  type BillingInvoiceReader,
  type GatewayCredentials,
  type GatewayKeys,
  type InvoiceOutstandingReader,
  type JobRunRecorder,
  type PayableBillingInvoice,
  type PayableInvoice,
} from '../../domain/ports';

/**
 * Sales invoices as payments sees them, for tests and demos. `ownerUserId` plays the customer link:
 * only that user finds the invoice through the customer-side read, as RLS does in production.
 */
export class InMemoryInvoiceOutstandingReader implements InvoiceOutstandingReader {
  private readonly invoices = new Map<
    string,
    { invoice: PayableInvoice; ownerUserId: UserId | null }
  >();

  set(invoice: PayableInvoice, ownerUserId: UserId | null = null): void {
    this.invoices.set(invoice.invoiceId, { invoice, ownerUserId });
  }

  findForOrganization(
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null> {
    const found = this.invoices.get(invoiceId);
    return Promise.resolve(
      ok(found?.invoice.organizationId === organizationId ? found.invoice : null),
    );
  }

  findForCustomer(
    userId: UserId,
    organizationId: OrganizationId,
    invoiceId: InvoiceId,
  ): AsyncResult<PayableInvoice | null> {
    const found = this.invoices.get(invoiceId);
    const owned = found?.ownerUserId === userId && found.invoice.organizationId === organizationId;
    return Promise.resolve(ok(owned ? found.invoice : null));
  }
}

/** Platform invoices as payments sees them, for tests and demos. */
export class InMemoryBillingInvoiceReader implements BillingInvoiceReader {
  private readonly invoices = new Map<string, PayableBillingInvoice>();

  set(invoice: PayableBillingInvoice): void {
    this.invoices.set(invoice.id, invoice);
  }

  find(
    organizationId: OrganizationId,
    id: BillingInvoiceId,
  ): AsyncResult<PayableBillingInvoice | null> {
    const invoice = this.invoices.get(id);
    return Promise.resolve(ok(invoice?.organizationId === organizationId ? invoice : null));
  }
}

export interface RecordedJobRun {
  readonly id: string;
  readonly name: string;
  readonly meta: Record<string, unknown>;
  outcome: 'running' | 'ok' | 'failed';
  error: string | null;
}

/** Records job runs in memory; the edge-functions composition root wires platform-admin's recorder. */
export class InMemoryJobRunRecorder implements JobRunRecorder {
  readonly runs: RecordedJobRun[] = [];

  start(name: string, meta: Readonly<Record<string, unknown>>): AsyncResult<string> {
    const id = `job-${this.runs.length + 1}`;
    this.runs.push({ id, name, meta: { ...meta }, outcome: 'running', error: null });
    return Promise.resolve(ok(id));
  }

  finish(
    runId: string,
    _name: string,
    outcome: 'ok' | 'failed',
    error: string | null,
    meta: Readonly<Record<string, unknown>>,
  ): AsyncResult<void> {
    const run = this.runs.find((r) => r.id === runId);
    if (run) {
      run.outcome = outcome;
      run.error = error;
      Object.assign(run.meta, meta);
    }
    return Promise.resolve(ok());
  }
}

/** Platform keys from configuration plus connected organizations' keys held in memory. */
export class InMemoryGatewayCredentials implements GatewayCredentials {
  private readonly connected = new Map<string, GatewayKeys>();

  constructor(private readonly platformKeys: GatewayKeys | null) {}

  platform(): GatewayKeys | null {
    return this.platformKeys;
  }

  forOrganization(organizationId: OrganizationId): AsyncResult<GatewayKeys | null> {
    return Promise.resolve(ok(this.connected.get(organizationId) ?? null));
  }

  saveForOrganization(organizationId: OrganizationId, keys: GatewayKeys): AsyncResult<string> {
    this.connected.set(organizationId, keys);
    return Promise.resolve(ok(`payments/${organizationId}/gateway`));
  }
}
