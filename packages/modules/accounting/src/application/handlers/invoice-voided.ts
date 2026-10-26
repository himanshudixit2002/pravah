import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok, systemClock, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { AccountingErrors } from '../../domain/errors';
import { INVENTORY_SOURCE_TYPES, SALES_SOURCE_TYPES } from '../../domain/posting-rules';
import { reverseJournal } from '../reverse-journal';
import { eventActor, type HandlerDeps } from './auto-post';

/**
 * A voided invoice is reversed, not deleted, and so is its COGS journal: the inventory module
 * returns voided stock at its original cost, so leaving COGS in place would understate inventory.
 *
 * Delivery is at least once and unordered. When the invoice journal does not exist yet the handler
 * fails, so the event is retried after `InvoiceIssued` has posted; a missing COGS journal is normal
 * (services, untracked items) and a late `InventoryIssued` for a voided invoice is skipped by the
 * auto-posting guard. An already reversed journal makes the handler a no-op.
 */
export function invoiceVoidedHandler(deps: HandlerDeps): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'accounting.onInvoiceVoided',
    event: 'InvoiceVoided',
    async handle(event, context): AsyncResult<void> {
      const organizationId = asId<'OrganizationId'>(event.payload.organizationId) as OrganizationId;
      const invoiceId = event.payload.invoiceId;
      const actor = eventActor(event, deps.clock ?? systemClock);
      const invoice = await deps.journals.findBySource(
        organizationId,
        SALES_SOURCE_TYPES.invoice,
        invoiceId,
      );
      if (!invoice.ok) return invoice;
      if (invoice.value === null)
        return err(
          AccountingErrors.JournalNotFound({ invoiceId, reason: 'invoice not posted yet; retry' }),
        );
      const cogs = await deps.journals.findBySource(
        organizationId,
        INVENTORY_SOURCE_TYPES.issue,
        invoiceId,
      );
      if (!cogs.ok) return cogs;
      for (const original of [invoice.value, cogs.value]) {
        if (original?.status !== 'posted') continue;
        const reversed = await reverseJournal(
          deps,
          organizationId,
          original,
          { journalDate: null, reason: `Invoice voided: ${event.payload.reason}` },
          actor,
        );
        if (!reversed.ok) return reversed;
        context.logger.info('voided invoice reversed', {
          invoiceId,
          journalId: original.id,
          reversalId: reversed.value.reversal.id,
        });
      }
      return ok();
    },
  });
}
