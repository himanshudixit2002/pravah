import {
  CommonErrors,
  Currency,
  Money,
  Quantity,
  asId,
  err,
  ok,
  type DomainError,
  type Result,
} from '@pravah/kernel';
import { type BatchInput } from '../domain/batch';
import {
  type AdjustLine,
  type InflowLine,
  type ItemRef,
  type OutflowLine,
  type ReserveLine,
  type ReturnLine,
  type TransferLineInput,
} from '../domain/operations';
import { type ReceiveRequest } from '../domain/transfer';
import { type BatchId, type ProductId, type VariantId } from '../domain/types';
import {
  type AdjustStockInputSchema,
  type InflowLineInputSchema,
  type OutflowLineInputSchema,
  type ReserveLineInputSchema,
  type ReturnLineInputSchema,
  type BatchInputSchema,
} from '../contracts/stock';
import {
  type ReceiveTransferLineInputSchema,
  type TransferLineInputSchema,
} from '../contracts/transfer';
import { type z } from 'zod';

/** "2.5" → 2500n. The contract regex allows at most three decimals, so this is exact. */
export function scaledOf(decimal: string): bigint {
  return Quantity.of(decimal).scaled;
}

export function itemRefOf(input: {
  variantId?: string | undefined;
  productId?: string | undefined;
}): ItemRef {
  return {
    variantId: input.variantId === undefined ? null : asId<'VariantId'>(input.variantId),
    productId: input.productId === undefined ? null : asId<'ProductId'>(input.productId),
  };
}

export function batchIdOf(id: string | undefined): BatchId | null {
  return id === undefined ? null : asId<'BatchId'>(id);
}

/** Unit costs arrive as money DTOs; an unknown currency is a validation failure, not a throw. */
export function costOf(
  dto: { amount: string; currency: string } | undefined,
): Result<Money | null, DomainError> {
  if (dto === undefined) return ok(null);
  if (!Currency.isKnown(dto.currency)) {
    return err(CommonErrors.ValidationFailed({ field: 'unitCost.currency', value: dto.currency }));
  }
  return ok(Money.of(BigInt(dto.amount), dto.currency));
}

export function batchInputOf(
  dto: z.output<typeof BatchInputSchema> | undefined,
): BatchInput | null {
  if (dto === undefined) return null;
  return {
    batchNumber: dto.batchNumber,
    expiryDate: dto.expiryDate ?? null,
    manufacturedDate: dto.manufacturedDate ?? null,
  };
}

export function toOutflowLines(
  lines: readonly z.output<typeof OutflowLineInputSchema>[],
): OutflowLine[] {
  return lines.map((line) => ({
    ...itemRefOf(line),
    quantity: scaledOf(line.quantity),
    batchId: batchIdOf(line.batchId),
    serialNumbers: line.serialNumbers ?? [],
  }));
}

export function toInflowLines(
  lines: readonly z.output<typeof InflowLineInputSchema>[],
): Result<InflowLine[], DomainError> {
  const out: InflowLine[] = [];
  for (const line of lines) {
    const cost = costOf(line.unitCost);
    if (!cost.ok) return cost;
    out.push({
      ...itemRefOf(line),
      quantity: scaledOf(line.quantity),
      unitCost: cost.value,
      batchId: batchIdOf(line.batchId),
      batch: batchInputOf(line.batch),
      serialNumbers: line.serialNumbers ?? [],
    });
  }
  return ok(out);
}

export function toAdjustLines(
  lines: z.output<typeof AdjustStockInputSchema>['lines'],
): Result<AdjustLine[], DomainError> {
  const out: AdjustLine[] = [];
  for (const line of lines) {
    const cost = costOf(line.unitCost);
    if (!cost.ok) return cost;
    out.push({
      ...itemRefOf(line),
      kind: line.kind,
      delta: line.delta === undefined ? null : scaledOf(line.delta),
      counted: line.counted === undefined ? null : scaledOf(line.counted),
      unitCost: cost.value,
      batchId: batchIdOf(line.batchId),
      batch: batchInputOf(line.batch),
      serialNumbers: line.serialNumbers ?? [],
    });
  }
  return ok(out);
}

export function toReserveLines(
  lines: readonly z.output<typeof ReserveLineInputSchema>[],
): ReserveLine[] {
  return lines.map((line) => ({ ...itemRefOf(line), quantity: scaledOf(line.quantity) }));
}

export function toReturnLines(
  lines: readonly z.output<typeof ReturnLineInputSchema>[],
): ReturnLine[] {
  return lines.map((line) => ({
    ...itemRefOf(line),
    quantity: scaledOf(line.quantity),
    serialNumbers: line.serialNumbers ?? [],
  }));
}

export function toTransferLines(
  lines: readonly z.output<typeof TransferLineInputSchema>[],
): TransferLineInput[] {
  return lines.map((line) => ({
    ...itemRefOf(line),
    quantity: scaledOf(line.quantity),
    batchId: batchIdOf(line.batchId),
    serialNumbers: line.serialNumbers ?? [],
  }));
}

export function toReceiveRequests(
  lines: readonly z.output<typeof ReceiveTransferLineInputSchema>[],
): ReceiveRequest[] {
  return lines.map((line) => ({
    lineId: asId<'StockTransferLineId'>(line.lineId),
    quantity: scaledOf(line.quantity),
    serialNumbers: line.serialNumbers ?? [],
  }));
}

/** Event payload quantities are `{ scaled, unit }`; inventory keeps the scaled integer. */
export function scaledFromPayload(quantity: { scaled: string }): bigint {
  return BigInt(quantity.scaled);
}

export function variantIdOf(id: string): VariantId {
  return asId<'VariantId'>(id);
}

export function productIdOf(id: string): ProductId {
  return asId<'ProductId'>(id);
}
