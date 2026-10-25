import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, systemClock, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { INVENTORY_SOURCE_TYPES, SALES_SOURCE_TYPES } from '../../domain/posting-rules';
import { reverseJournal } from '../reverse-journal';
import { eventActor, type HandlerDeps } from './auto-post';

/**
 * A voided invoice is reversed, not deleted. Its COGS journal is reversed too: the inventory module
 * returns voided stock at its original cost, so leaving COGS in place would understate inventory.
 * Either journal may be missing (voided before the worker posted it) or already reversed; both are
 * fine for an at-least-once handler.
 */
export function invoiceVoidedHandler(deps: HandlerDeps): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'accounting.onInvoiceVoided',
    event: 'InvoiceVoided',
    async handle(event, context): AsyncResult<void> {
      const organizationId = asId<'OrganizationId'>(event.payload.organizationId) as OrganizationId;
      const actor = eventActor(event, deps.clock ?? systemClock);
      const sources = [SALES_SOURCE_TYPES.invoice, INVENTORY_SOURCE_TYPES.issue];
      for (const sourceType of sources) {
        const original = await deps.journals.findBySource(
          organizationId,
          sourceType,
          event.payload.invoiceId,
        );
        if (!original.ok) return original;
        if (original.value === null) {
          context.logger.info('voided invoice had no journal to reverse', {
            invoiceId: event.payload.invoiceId,
            sourceType,
          });
          continue;
        }
        if (original.value.status !== 'posted') continue;
        const reversed = await reverseJournal(
          deps,
          organizationId,
          original.value,
          { journalDate: null, reason: `Invoice voided: ${event.payload.reason}` },
          actor,
        );
        if (!reversed.ok) return reversed;
      }
      return ok();
    },
  });
}
