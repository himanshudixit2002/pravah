import { defineHandler, type EventHandler } from '@pravah/events';
import { ok, type AsyncResult } from '@pravah/kernel';
import { type OutflowLine } from '../../domain/operations';
import { type InventoryDeps } from '../deps';
import { metaFromEvent } from '../meta';
import { issueStock } from '../stock-service';
import { itemOf, locationOf, orgOf } from './shared';

type Deps = Pick<InventoryDeps, 'stock' | 'publisher' | 'ids' | 'clock'>;

/**
 * Issues the invoice's product lines (untracked variants and services are skipped by the issue
 * itself). Sales calls `inventory_issue` inside `sales_issue_invoice`, so normally a movement with
 * this invoice id exists and the issue replays without effect or event.
 */
export function invoiceIssuedHandler(deps: Deps): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: 'inventory.onInvoiceIssued',
    event: 'InvoiceIssued',
    async handle(event): AsyncResult<void> {
      const p = event.payload;
      const lines: OutflowLine[] = [];
      for (const line of p.lines) {
        const item = itemOf(line);
        if (item === null) continue;
        lines.push({
          ...item,
          quantity: BigInt(line.quantity.scaled),
          batchId: null,
          serialNumbers: [],
        });
      }
      if (lines.length === 0) return ok();
      const outcome = await issueStock(
        deps,
        {
          organizationId: orgOf(p.organizationId),
          locationId: locationOf(p.branchId),
          reference: { type: 'invoice', id: p.invoiceId },
          lines,
          allowNegative: null,
        },
        metaFromEvent(event, deps.clock),
      );
      return outcome.ok ? ok() : outcome;
    },
  });
}
