import { defineHandler, type EventHandler } from '@pravah/events';
import { all } from '@pravah/kernel';
import { dayOf } from '../../domain/calendar';
import { billCostMeasures, expenseDelta } from '../../domain/costs';
import {
  handlerName,
  minorIn,
  organizationOf,
  settle,
  settleAll,
  type HandlerDeps,
} from './support';

/** Expense lines and stock purchases for the cost KPIs, plus the bill itself for payables ageing. */
export function onVendorBillRecorded(deps: HandlerDeps): EventHandler<'VendorBillRecorded'> {
  return defineHandler({
    name: handlerName('VendorBillRecorded'),
    event: 'VendorBillRecorded',
    async handle(event, context) {
      const p = event.payload;
      const currency = p.total.currency;
      const taxable = all(
        p.lines.map((line) => minorIn(line.taxableAmount, currency, 'lines.taxableAmount')),
      );
      if (!taxable.ok) return taxable;
      const organizationId = organizationOf(p.organizationId);
      const day = dayOf(deps.calendar, p.billDate);
      const measures = billCostMeasures(
        p.lines.map((line, i) => ({ kind: line.kind, taxableAmount: taxable.value[i] ?? 0n })),
      );
      return settleAll(
        [
          () =>
            deps.costs.applyExpense(
              event.id,
              expenseDelta(organizationId, day, currency, measures),
            ),
          () =>
            deps.costs.applyBill(event.id, {
              kind: 'recorded',
              organizationId,
              billId: p.billId,
              record: {
                vendorId: p.vendorId,
                day,
                dueDay: p.dueAt === null ? null : dayOf(deps.calendar, p.dueAt),
                total: BigInt(p.total.amount),
                currency,
              },
            }),
        ],
        context,
        event,
      );
    },
  });
}

export function onVendorBillPaid(deps: HandlerDeps): EventHandler<'VendorBillPaid'> {
  return defineHandler({
    name: handlerName('VendorBillPaid'),
    event: 'VendorBillPaid',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.costs.applyBill(event.id, {
        kind: 'paid',
        organizationId: organizationOf(p.organizationId),
        billId: p.billId,
        amount: BigInt(p.amount.amount),
      });
      return settle(outcome, context, event);
    },
  });
}

/** `amount` is net of the GST input in `taxAmount`, as accounting posts it. */
export function onExpenseRecorded(deps: HandlerDeps): EventHandler<'ExpenseRecorded'> {
  return defineHandler({
    name: handlerName('ExpenseRecorded'),
    event: 'ExpenseRecorded',
    async handle(event, context) {
      const p = event.payload;
      const tax = minorIn(p.taxAmount, p.amount.currency, 'taxAmount');
      if (!tax.ok) return tax;
      const delta = expenseDelta(
        organizationOf(p.organizationId),
        dayOf(deps.calendar, p.at),
        p.amount.currency,
        {
          expenses: BigInt(p.amount.amount),
          expenseTax: tax.value,
        },
      );
      return settle(await deps.costs.applyExpense(event.id, delta), context, event);
    },
  });
}

/** Cost of goods sold, or promotional cost for prize stock, on the day the stock left. */
export function onInventoryIssued(deps: HandlerDeps): EventHandler<'InventoryIssued'> {
  return defineHandler({
    name: handlerName('InventoryIssued'),
    event: 'InventoryIssued',
    async handle(event, context) {
      const p = event.payload;
      const cost = BigInt(p.totalCost.amount);
      const delta = expenseDelta(
        organizationOf(p.organizationId),
        dayOf(deps.calendar, event.occurredAt),
        p.totalCost.currency,
        p.sourceType === 'prize' ? { promoCost: cost } : { cogs: cost },
      );
      return settle(await deps.costs.applyExpense(event.id, delta), context, event);
    },
  });
}

// -----------------------------------------------------------------------------------------------
// Stock
// -----------------------------------------------------------------------------------------------

/** Inventory's reading when an item crossed its reorder level opens (or refreshes) a low-stock row. */
export function onStockLow(deps: HandlerDeps): EventHandler<'StockLow'> {
  return defineHandler({
    name: handlerName('StockLow'),
    event: 'StockLow',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.costs.applyStock(event.id, {
        kind: 'snapshot',
        snapshot: {
          item: {
            organizationId: organizationOf(p.organizationId),
            locationId: p.locationId,
            productId: p.productId,
            variantId: p.variantId,
          },
          onHandScaled: BigInt(p.quantityOnHand.scaled),
          reorderScaled: BigInt(p.reorderLevel.scaled),
          unit: p.quantityOnHand.unit,
          at: new Date(event.occurredAt),
        },
      });
      return settle(outcome, context, event);
    },
  });
}

/** Manual adjustments move the estimate of an item that is low. */
export function onStockAdjusted(deps: HandlerDeps): EventHandler<'StockAdjusted'> {
  return defineHandler({
    name: handlerName('StockAdjusted'),
    event: 'StockAdjusted',
    async handle(event, context) {
      const p = event.payload;
      const outcome = await deps.costs.applyStock(event.id, {
        kind: 'deltas',
        deltas: [
          {
            item: {
              organizationId: organizationOf(p.organizationId),
              locationId: p.locationId,
              productId: p.productId,
              variantId: p.variantId,
            },
            deltaScaled: BigInt(p.delta.scaled),
            unit: p.delta.unit,
            at: new Date(event.occurredAt),
          },
        ],
      });
      return settle(outcome, context, event);
    },
  });
}

/** Received stock replenishes low items. */
export function onGoodsReceived(deps: HandlerDeps): EventHandler<'GoodsReceived'> {
  return defineHandler({
    name: handlerName('GoodsReceived'),
    event: 'GoodsReceived',
    async handle(event, context) {
      const p = event.payload;
      const organizationId = organizationOf(p.organizationId);
      const at = new Date(p.receivedAt);
      const outcome = await deps.costs.applyStock(event.id, {
        kind: 'deltas',
        deltas: p.lines.map((line) => ({
          item: {
            organizationId,
            locationId: p.locationId,
            productId: line.productId,
            variantId: line.variantId,
          },
          deltaScaled: BigInt(line.quantity.scaled),
          unit: line.quantity.unit,
          at,
        })),
      });
      return settle(outcome, context, event);
    },
  });
}
