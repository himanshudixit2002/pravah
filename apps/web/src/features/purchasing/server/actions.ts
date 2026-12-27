'use server';

import type {
  DebitNoteDto,
  ExpenseCategoryDto,
  ExpenseDto,
  GoodsReceiptDto,
  PurchaseOrderDto,
  RecurringExpenseDto,
  VendorBillDto,
  VendorDto,
  VendorPaymentDto,
} from '@pravah/purchasing';
import {
  ArchiveVendorInputSchema,
  CancelPurchaseOrderInputSchema,
  CreateExpenseCategoryInputSchema,
  CreatePurchaseOrderInputSchema,
  CreateRecurringExpenseInputSchema,
  CreateVendorInputSchema,
  IssueDebitNoteInputSchema,
  PurchaseOrderActionInputSchema,
  ReceiveGoodsInputSchema,
  RecordExpenseInputSchema,
  RecordVendorBillInputSchema,
  RecordVendorPaymentInputSchema,
  ReturnToVendorInputSchema,
  SetRecurringExpenseActiveInputSchema,
  UpdateVendorInputSchema,
  VoidVendorBillInputSchema,
} from '@pravah/purchasing';
import { ok, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { OrgScope } from '@/features/catalog/shared/org-slug';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { getPurchasing } from './purchasing';

/** Receipts and returns change stock: storefront availability of those products may change. */
function stockChanged(productIds: readonly (string | null)[]): void {
  for (const productId of new Set(productIds)) if (productId) expireTags(cacheTags.product(productId));
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------

export const createVendorAction = defineAction(
  OrgScope.extend(CreateVendorInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.createVendor.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.createVendor' },
);

export const updateVendorAction = defineAction(
  OrgScope.extend(UpdateVendorInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.updateVendor.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.updateVendor' },
);

export const archiveVendorAction = defineAction(
  OrgScope.extend(ArchiveVendorInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.archiveVendor.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.archiveVendor' },
);

export interface VendorPick {
  readonly id: string;
  readonly name: string;
  readonly gstin: string | null;
}

/** Live vendors matching a search, for the document forms' vendor picker. */
export const searchVendorsAction = defineAction(
  OrgScope.extend({ query: z.string().trim().max(100) }),
  async ({ orgSlug, query }, { orgActor }): AsyncResult<VendorPick[]> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const page = await purchasing.queries.listVendors.execute(
      { ...(query === '' ? {} : { search: query }), limit: 20 },
      actor.ctx,
    );
    if (!page.ok) return page;
    return ok(page.value.items.map((vendor) => ({ id: vendor.id, name: vendor.name, gstin: vendor.gstin })));
  },
  { name: 'purchasing.searchVendors' },
);

// ---------------------------------------------------------------------------
// Purchase orders and goods receipts
// ---------------------------------------------------------------------------

export const createPurchaseOrderAction = defineAction(
  OrgScope.extend(CreatePurchaseOrderInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<PurchaseOrderDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.createPurchaseOrder.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.createPurchaseOrder' },
);

const ORDER_STEPS = ['send', 'close'] as const;

/** Sends a draft order to the vendor, or closes a received (or short-received) one. */
export const purchaseOrderStepAction = defineAction(
  OrgScope.extend({ ...PurchaseOrderActionInputSchema.shape, step: z.enum(ORDER_STEPS) }),
  async ({ orgSlug, step, ...input }, { orgActor }): AsyncResult<PurchaseOrderDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const useCase = step === 'send' ? purchasing.useCases.sendPurchaseOrder : purchasing.useCases.closePurchaseOrder;
    const result = await useCase.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.purchaseOrderStep' },
);

export const cancelPurchaseOrderAction = defineAction(
  OrgScope.extend(CancelPurchaseOrderInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<PurchaseOrderDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.cancelPurchaseOrder.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.cancelPurchaseOrder' },
);

/** Receives goods (against an order or standalone): stock goes in, the order's open quantity drops. */
export const receiveGoodsAction = defineAction(
  ReceiveGoodsInputSchema.and(OrgScope),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<GoodsReceiptDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.receiveGoods.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.lines.map((line) => line.productId));
    refresh();
    return result;
  },
  { name: 'purchasing.receiveGoods' },
);

export interface UnbilledLine {
  readonly goodsReceiptLineId: string;
  readonly receiptNumber: string | null;
  readonly description: string;
  readonly unbilled: string;
  readonly unit: string;
  readonly unitCost: { readonly amount: string; readonly currency: string };
}

/** Receipt lines of a vendor not billed yet, for a bill "from receipts". */
export const unbilledLinesAction = defineAction(
  OrgScope.extend({ vendorId: z.uuid() }),
  async ({ orgSlug, vendorId }, { orgActor }): AsyncResult<UnbilledLine[]> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const page = await purchasing.queries.listGoodsReceipts.execute({ vendorId, limit: 100 }, actor.ctx);
    if (!page.ok) return page;
    return ok(
      page.value.items.flatMap((receipt) =>
        receipt.lines.flatMap((line) => {
          const unbilled = BigInt(line.quantity.scaled) - BigInt(line.billedQuantity.scaled) - BigInt(line.returnedQuantity.scaled);
          if (unbilled <= 0n) return [];
          return [
            {
              goodsReceiptLineId: line.id,
              receiptNumber: receipt.number,
              description: line.description,
              unbilled: scaledText(unbilled),
              unit: line.quantity.unit,
              unitCost: line.unitCost,
            },
          ];
        }),
      ),
    );
  },
  { name: 'purchasing.unbilledLines' },
);

/** A scaled quantity (×1000) as the decimal string forms show: 2500n → "2.5". */
function scaledText(scaled: bigint): string {
  const whole = scaled / 1000n;
  const fraction = (scaled % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction === '' ? whole.toString() : `${whole}.${fraction}`;
}

// ---------------------------------------------------------------------------
// Bills, payments, debit notes and returns
// ---------------------------------------------------------------------------

export const recordBillAction = defineAction(
  RecordVendorBillInputSchema.and(OrgScope),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorBillDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.recordVendorBill.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.recordBill' },
);

export const voidBillAction = defineAction(
  OrgScope.extend(VoidVendorBillInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorBillDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.voidVendorBill.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.voidBill' },
);

export const recordPaymentAction = defineAction(
  RecordVendorPaymentInputSchema.and(OrgScope),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<VendorPaymentDto[]> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.recordVendorPayment.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.recordPayment' },
);

export const issueDebitNoteAction = defineAction(
  OrgScope.extend(IssueDebitNoteInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<DebitNoteDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.issueDebitNote.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.issueDebitNote' },
);

export const returnToVendorAction = defineAction(
  OrgScope.extend(ReturnToVendorInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<DebitNoteDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.returnToVendor.execute(input, actor.ctx);
    if (!result.ok) return result;
    stockChanged(result.value.lines.map((line) => line.productId));
    refresh();
    return result;
  },
  { name: 'purchasing.returnToVendor' },
);

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export const recordExpenseAction = defineAction(
  OrgScope.extend(RecordExpenseInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<ExpenseDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.recordExpense.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.recordExpense' },
);

export const createExpenseCategoryAction = defineAction(
  OrgScope.extend(CreateExpenseCategoryInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<ExpenseCategoryDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.createExpenseCategory.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.createExpenseCategory' },
);

export const createRecurringExpenseAction = defineAction(
  OrgScope.extend(CreateRecurringExpenseInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<RecurringExpenseDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.createRecurringExpense.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.createRecurringExpense' },
);

export const setRecurringExpenseActiveAction = defineAction(
  OrgScope.extend(SetRecurringExpenseActiveInputSchema.shape),
  async ({ orgSlug, ...input }, { orgActor }): AsyncResult<RecurringExpenseDto> => {
    const [actor, purchasing] = await Promise.all([orgActor(orgSlug), getPurchasing()]);
    const result = await purchasing.useCases.setRecurringExpenseActive.execute(input, actor.ctx);
    if (result.ok) refresh();
    return result;
  },
  { name: 'purchasing.setRecurringExpenseActive' },
);
