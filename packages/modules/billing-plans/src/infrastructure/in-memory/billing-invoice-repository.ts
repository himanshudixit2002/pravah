import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import {
  applyPayment,
  type BillingInvoice,
  type BillingInvoiceId,
  type FileId,
} from '../../domain/billing-invoice';
import { BillingErrors } from '../../domain/errors';
import {
  type BillingInvoiceRepository,
  type RecordPlatformPaymentCommand,
  type RecordPlatformPaymentResult,
} from '../../domain/ports';
import { Subscription } from '../../domain/subscription';
import { type InMemoryBillingStore } from './store';

export class InMemoryBillingInvoiceRepository implements BillingInvoiceRepository {
  constructor(private readonly store: InMemoryBillingStore) {}

  findById(id: BillingInvoiceId): AsyncResult<BillingInvoice | null> {
    return Promise.resolve(ok(this.store.invoices.get(id) ?? null));
  }

  listByOrganization(
    organizationId: OrganizationId,
    limit: number,
  ): AsyncResult<readonly BillingInvoice[]> {
    const invoices = [...this.store.invoices.values()]
      .filter((invoice) => invoice.organizationId === organizationId)
      .sort(
        (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.number.localeCompare(a.number),
      )
      .slice(0, limit);
    return Promise.resolve(ok(invoices));
  }

  async recordPayment(
    command: RecordPlatformPaymentCommand,
  ): AsyncResult<RecordPlatformPaymentResult> {
    const invoice = this.resolve(command);
    if (invoice === null) {
      return err(
        BillingErrors.InvoiceNotFound({
          invoiceId: command.invoiceId,
          subscriptionId: command.subscriptionId,
        }),
      );
    }
    const applied = applyPayment(invoice, {
      paymentId: command.paymentId,
      amount: command.amount,
      paidAt: command.paidAt,
    });
    if (!applied.ok) return applied;
    this.store.invoices.set(invoice.id, applied.value.invoice);
    let subscriptionRecovered = false;
    const props = this.store.subscriptions.get(invoice.subscriptionId);
    if (applied.value.changed && props?.status === 'past_due') {
      const subscription = Subscription.rehydrate(props);
      const recovered = subscription.recover(this.store.clock.now(), command.actorId);
      if (!recovered.ok) return recovered;
      const committed = await this.store.commit(subscription, null, command, false);
      if (!committed.ok) return committed;
      subscriptionRecovered = recovered.value.changed;
    }
    return ok({
      invoice: applied.value.invoice,
      changed: applied.value.changed,
      subscriptionRecovered,
    });
  }

  attachPdf(id: BillingInvoiceId, fileId: FileId): AsyncResult<BillingInvoice> {
    const invoice = this.store.invoices.get(id);
    if (invoice === undefined)
      return Promise.resolve(err(BillingErrors.InvoiceNotFound({ invoiceId: id })));
    const updated = { ...invoice, pdfFileId: fileId, version: invoice.version + 1 };
    this.store.invoices.set(id, updated);
    return Promise.resolve(ok(updated));
  }

  /** The named invoice of the organization, or the oldest due invoice of the subscription. */
  private resolve(command: RecordPlatformPaymentCommand): BillingInvoice | null {
    if (command.invoiceId !== null) {
      const invoice = this.store.invoices.get(command.invoiceId);
      return invoice?.organizationId === command.organizationId ? invoice : null;
    }
    const candidates = [...this.store.invoices.values()]
      .filter(
        (invoice) =>
          invoice.organizationId === command.organizationId &&
          invoice.subscriptionId === command.subscriptionId &&
          invoice.status === 'due',
      )
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || a.number.localeCompare(b.number));
    return candidates[0] ?? null;
  }
}
