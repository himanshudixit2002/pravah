import { z } from 'zod';
import { INVENTORY_LIMITS, TRANSFER_STATUSES } from '../domain/types';
import {
  CursorSchema,
  ExpectedVersionSchema,
  ITEM_MESSAGE,
  IsoDateTimeSchema,
  LimitSchema,
  MoneyDtoSchema,
  NotesSchema,
  QuantityStringSchema,
  ReasonSchema,
  SerialNumbersSchema,
  UuidSchema,
  hasExactlyOneItem,
  itemRefShape,
} from './common';

export const TransferLineInputSchema = z
  .object({
    ...itemRefShape,
    quantity: QuantityStringSchema,
    /** A line moves one batch; omitted moves unbatched stock. */
    batchId: UuidSchema.optional(),
    serialNumbers: SerialNumbersSchema.optional(),
  })
  .refine(hasExactlyOneItem, ITEM_MESSAGE);

export const CreateTransferInputSchema = z.object({
  /** Optional client id: creating the same id twice returns the first transfer. */
  transferId: UuidSchema.optional(),
  fromLocationId: UuidSchema,
  toLocationId: UuidSchema,
  lines: z.array(TransferLineInputSchema).min(1).max(INVENTORY_LIMITS.maxLines),
  notes: NotesSchema.nullable().optional(),
});
export type CreateTransferInput = z.input<typeof CreateTransferInputSchema>;

export const DispatchTransferInputSchema = z.object({
  transferId: UuidSchema,
  expectedVersion: ExpectedVersionSchema.optional(),
});
export type DispatchTransferInput = z.input<typeof DispatchTransferInputSchema>;

export const ReceiveTransferLineInputSchema = z.object({
  lineId: UuidSchema,
  quantity: QuantityStringSchema,
  serialNumbers: SerialNumbersSchema.optional(),
});

export const ReceiveTransferInputSchema = z.object({
  transferId: UuidSchema,
  /** Idempotency key of this receipt; a retry with the same id changes nothing. */
  receiptId: UuidSchema,
  /** Omitted or null: receive everything still in transit. */
  lines: z
    .array(ReceiveTransferLineInputSchema)
    .min(1)
    .max(INVENTORY_LIMITS.maxLines)
    .nullable()
    .optional(),
  expectedVersion: ExpectedVersionSchema.optional(),
});
export type ReceiveTransferInput = z.input<typeof ReceiveTransferInputSchema>;

export const CancelTransferInputSchema = z.object({
  transferId: UuidSchema,
  reason: ReasonSchema.nullable().optional(),
  expectedVersion: ExpectedVersionSchema.optional(),
});
export type CancelTransferInput = z.input<typeof CancelTransferInputSchema>;

export const GetTransferInputSchema = z.object({ transferId: UuidSchema });
export type GetTransferInput = z.input<typeof GetTransferInputSchema>;

export const ListTransfersInputSchema = z.object({
  status: z.enum(TRANSFER_STATUSES).optional(),
  locationId: UuidSchema.optional(),
  limit: LimitSchema.optional(),
  cursor: CursorSchema.optional(),
});
export type ListTransfersInput = z.input<typeof ListTransfersInputSchema>;

export const TransferLineDtoSchema = z.object({
  id: UuidSchema,
  lineNo: z.number().int().positive(),
  variantId: UuidSchema,
  productId: UuidSchema,
  unit: z.string(),
  quantity: z.string(),
  received: z.string(),
  outstanding: z.string(),
  batchId: UuidSchema.nullable(),
  serialNumbers: z.array(z.string()),
  receivedSerials: z.array(z.string()),
  unitCost: MoneyDtoSchema.nullable(),
  value: MoneyDtoSchema,
  valueReceived: MoneyDtoSchema,
});
export type TransferLineDto = z.infer<typeof TransferLineDtoSchema>;

export const TransferDtoSchema = z.object({
  id: UuidSchema,
  number: z.string(),
  fromLocationId: UuidSchema,
  toLocationId: UuidSchema,
  status: z.enum(TRANSFER_STATUSES),
  isPartiallyReceived: z.boolean(),
  notes: z.string().nullable(),
  lines: z.array(TransferLineDtoSchema),
  dispatchedAt: IsoDateTimeSchema.nullable(),
  dispatchedBy: UuidSchema.nullable(),
  receivedAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type TransferDto = z.infer<typeof TransferDtoSchema>;
