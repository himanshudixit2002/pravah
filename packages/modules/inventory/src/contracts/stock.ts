import { z } from 'zod';
import { RETURN_ORIGINAL } from '../domain/references';
import {
  ADJUSTMENT_KINDS,
  INVENTORY_LIMITS,
  ISSUE_REFERENCE_TYPES,
  RECEIPT_REFERENCE_TYPES,
  RESERVATION_REFERENCE_TYPES,
  RETURN_REFERENCE_TYPES,
} from '../domain/types';
import {
  CostInputSchema,
  ITEM_MESSAGE,
  IsoDateSchema,
  IsoDateTimeSchema,
  QuantityStringSchema,
  ReasonSchema,
  SerialNumbersSchema,
  SignedQuantityStringSchema,
  UuidSchema,
  hasExactlyOneItem,
  itemRefShape,
} from './common';

const lines = <T extends z.ZodType>(line: T) => z.array(line).min(1).max(INVENTORY_LIMITS.maxLines);

export const BatchInputSchema = z.object({
  batchNumber: z.string().trim().min(1).max(INVENTORY_LIMITS.maxBatchNumberLength),
  expiryDate: IsoDateSchema.nullable().optional(),
  manufacturedDate: IsoDateSchema.nullable().optional(),
});
export type BatchInputDto = z.input<typeof BatchInputSchema>;

export const OutflowLineInputSchema = z
  .object({
    ...itemRefShape,
    quantity: QuantityStringSchema,
    batchId: UuidSchema.optional(),
    serialNumbers: SerialNumbersSchema.optional(),
  })
  .refine(hasExactlyOneItem, ITEM_MESSAGE);

export const IssueStockInputSchema = z.object({
  /** Omitted or null: the organization's default branch. */
  locationId: UuidSchema.nullable().optional(),
  reference: z.object({ type: z.enum(ISSUE_REFERENCE_TYPES), id: UuidSchema }),
  lines: lines(OutflowLineInputSchema),
  /** `false` refuses negative stock even where the organization allows it. */
  allowNegative: z.boolean().nullable().optional(),
});
export type IssueStockInput = z.input<typeof IssueStockInputSchema>;

export const InflowLineInputSchema = z
  .object({
    ...itemRefShape,
    quantity: QuantityStringSchema,
    unitCost: CostInputSchema.optional(),
    batchId: UuidSchema.optional(),
    batch: BatchInputSchema.optional(),
    serialNumbers: SerialNumbersSchema.optional(),
  })
  .refine(hasExactlyOneItem, ITEM_MESSAGE)
  .refine(
    (l) => l.batchId === undefined || l.batch === undefined,
    'give batchId or batch, not both',
  );

export const ReceiveStockInputSchema = z.object({
  locationId: UuidSchema.nullable().optional(),
  reference: z.object({ type: z.enum(RECEIPT_REFERENCE_TYPES), id: UuidSchema }),
  lines: lines(InflowLineInputSchema),
  receivedAt: IsoDateTimeSchema.optional(),
});
export type ReceiveStockInput = z.input<typeof ReceiveStockInputSchema>;

export const AdjustLineInputSchema = z
  .object({
    ...itemRefShape,
    kind: z.enum(ADJUSTMENT_KINDS).default('adjustment'),
    /** Signed change ("-2", "1.5"). */
    delta: SignedQuantityStringSchema.optional(),
    /** Stock take: the counted quantity; the difference becomes the movement. */
    counted: QuantityStringSchema.optional(),
    unitCost: CostInputSchema.optional(),
    batchId: UuidSchema.optional(),
    batch: BatchInputSchema.optional(),
    serialNumbers: SerialNumbersSchema.optional(),
  })
  .refine(hasExactlyOneItem, ITEM_MESSAGE)
  .refine((l) => (l.delta === undefined) !== (l.counted === undefined), 'give delta or counted')
  .refine(
    (l) => l.batchId === undefined || l.batch === undefined,
    'give batchId or batch, not both',
  );

export const AdjustStockInputSchema = z.object({
  locationId: UuidSchema,
  lines: lines(AdjustLineInputSchema),
  reason: ReasonSchema,
  /** Makes a retried adjustment a no-op that returns the first result. */
  idempotencyKey: z.string().trim().min(8).max(200).optional(),
});
export type AdjustStockInput = z.input<typeof AdjustStockInputSchema>;

export const ReserveLineInputSchema = z
  .object({ ...itemRefShape, quantity: QuantityStringSchema })
  .refine(hasExactlyOneItem, ITEM_MESSAGE);

export const ReservationReferenceSchema = z.object({
  type: z.enum(RESERVATION_REFERENCE_TYPES),
  id: UuidSchema,
});

export const ReserveStockInputSchema = z.object({
  locationId: UuidSchema.nullable().optional(),
  reference: ReservationReferenceSchema,
  /** Omitted or null: activate the lines staged for the reference. */
  lines: lines(ReserveLineInputSchema).nullable().optional(),
  allowNegative: z.boolean().nullable().optional(),
});
export type ReserveStockInput = z.input<typeof ReserveStockInputSchema>;

export const ReleaseReservationInputSchema = z.object({ reference: ReservationReferenceSchema });
export type ReleaseReservationInput = z.input<typeof ReleaseReservationInputSchema>;

export const ReturnLineInputSchema = z
  .object({
    ...itemRefShape,
    quantity: QuantityStringSchema,
    serialNumbers: SerialNumbersSchema.optional(),
  })
  .refine(hasExactlyOneItem, ITEM_MESSAGE);

export const ReturnStockInputSchema = z
  .object({
    /** Omitted or null: each unit goes back where it was issued from. */
    locationId: UuidSchema.nullable().optional(),
    reference: z.object({ type: z.enum(RETURN_REFERENCE_TYPES), id: UuidSchema }),
    original: z.object({ type: z.enum(ISSUE_REFERENCE_TYPES), id: UuidSchema }),
    /** Omitted or null: everything issued and not yet returned. */
    lines: lines(ReturnLineInputSchema).nullable().optional(),
  })
  .refine(
    (input) => RETURN_ORIGINAL[input.reference.type] === input.original.type,
    'the return does not match the kind of issue it reverses',
  );
export type ReturnStockInput = z.input<typeof ReturnStockInputSchema>;

export const SetReorderLevelInputSchema = z.object({
  variantId: UuidSchema,
  locationId: UuidSchema,
  /** Null removes the location override. */
  reorderLevel: QuantityStringSchema.nullable(),
});
export type SetReorderLevelInput = z.input<typeof SetReorderLevelInputSchema>;
