import { z } from 'zod';
import { defineEvent } from '../envelope';
import {
  IsoDateTimeSchema,
  MoneySchema,
  QuantitySchema,
  TaxBreakupLineSchema,
  UuidSchema,
} from '../schemas';

export const VendorBillRecorded = defineEvent(
  'VendorBillRecorded',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    billNumber: z.string(),
    vendorId: UuidSchema,
    billDate: IsoDateTimeSchema,
    dueAt: IsoDateTimeSchema.nullable(),
    subtotal: MoneySchema,
    taxTotal: MoneySchema,
    total: MoneySchema,
    taxBreakup: z.array(TaxBreakupLineSchema),
    lines: z.array(
      z.object({
        kind: z.enum(['inventory', 'expense', 'asset']),
        productId: UuidSchema.nullable(),
        expenseCategoryKey: z.string().nullable(),
        description: z.string(),
        quantity: QuantitySchema.nullable(),
        taxableAmount: MoneySchema,
        taxAmount: MoneySchema,
      }),
    ),
    reverseCharge: z.boolean(),
  }),
);

export const VendorBillPaid = defineEvent(
  'VendorBillPaid',
  1,
  z.object({
    organizationId: UuidSchema,
    billId: UuidSchema,
    vendorId: UuidSchema,
    paymentId: UuidSchema,
    amount: MoneySchema,
    bankAccountId: UuidSchema.nullable(),
    paidAt: IsoDateTimeSchema,
  }),
);

export const ExpenseRecorded = defineEvent(
  'ExpenseRecorded',
  1,
  z.object({
    organizationId: UuidSchema,
    expenseId: UuidSchema,
    categoryKey: z.string(),
    amount: MoneySchema,
    taxAmount: MoneySchema,
    paidFromAccountId: UuidSchema.nullable(),
    at: IsoDateTimeSchema,
    receiptFileId: UuidSchema.nullable(),
  }),
);

export const GoodsReceived = defineEvent(
  'GoodsReceived',
  1,
  z.object({
    organizationId: UuidSchema,
    receiptId: UuidSchema,
    purchaseOrderId: UuidSchema.nullable(),
    locationId: UuidSchema,
    lines: z.array(
      z.object({
        productId: UuidSchema,
        variantId: UuidSchema.nullable(),
        quantity: QuantitySchema,
        unitCost: MoneySchema,
      }),
    ),
    receivedAt: IsoDateTimeSchema,
  }),
);

export const purchasingEvents = {
  VendorBillRecorded,
  VendorBillPaid,
  ExpenseRecorded,
  GoodsReceived,
} as const;
