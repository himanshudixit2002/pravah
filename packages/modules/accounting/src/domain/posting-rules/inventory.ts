import { Money, ok } from '@pravah/kernel';
import { compactLines, credit, debit } from '../journal-line';
import { toIsoDate } from '../dates';
import { dateOf, moneyOf, type PostingRule } from './types';

export const INVENTORY_SOURCE_TYPES = {
  issue: 'inventory_issue',
  receipt: 'goods_receipt',
} as const;

/** Cost of goods sold: Dr COGS / Cr Inventory. Prize stock is expensed by `PrizeFulfilled` instead. */
export const inventoryIssuedRule: PostingRule<'InventoryIssued'> = (event, context) => {
  const p = event.payload;
  if (p.sourceType === 'prize') return ok(null);
  const cogs = context.mapping.require('cogs');
  if (!cogs.ok) return cogs;
  const inventory = context.mapping.require('inventory');
  if (!inventory.ok) return inventory;
  const cost = moneyOf(p.totalCost);
  return ok({
    journalDate: toIsoDate(new Date(event.occurredAt), context.settings.timeZone),
    narration: `Cost of goods issued for ${p.sourceType}`,
    sourceType: INVENTORY_SOURCE_TYPES.issue,
    sourceId: p.sourceId,
    branchId: null,
    lines: compactLines([debit(cogs.value, cost), credit(inventory.value, cost)]),
  });
};

/** Goods received, bill pending: Dr Inventory / Cr Goods Received Not Invoiced. */
export const goodsReceivedRule: PostingRule<'GoodsReceived'> = (event, context) => {
  const p = event.payload;
  const inventory = context.mapping.require('inventory');
  if (!inventory.ok) return inventory;
  const grni = context.mapping.require('grni');
  if (!grni.ok) return grni;
  let total = Money.zero(context.settings.currency);
  for (const line of p.lines) {
    // quantity.scaled is the quantity x 1000; cost = unitCost x quantity.
    total = total.add(moneyOf(line.unitCost).multiplyRational(BigInt(line.quantity.scaled), 1000n));
  }
  return ok({
    journalDate: dateOf(p.receivedAt, context.settings),
    narration: `Goods received ${p.receiptId}`,
    sourceType: INVENTORY_SOURCE_TYPES.receipt,
    sourceId: p.receiptId,
    branchId: null,
    lines: compactLines([debit(inventory.value, total), credit(grni.value, total)]),
  });
};
