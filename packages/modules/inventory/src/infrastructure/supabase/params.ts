import { type BatchInput } from '../../domain/batch';
import {
  type AdjustLine,
  type InflowLine,
  type ItemRef,
  type OutflowLine,
  type ReserveLine,
  type ReturnLine,
  type TransferLineInput,
} from '../../domain/operations';
import { type ReceiveRequest } from '../../domain/transfer';

/**
 * Commands → the jsonb line arrays the SQL functions take (documented in the LLD for the modules
 * that call them from SQL). Integers travel as strings so nothing loses precision.
 */
const item = (line: ItemRef) => ({
  ...(line.variantId === null ? {} : { variantId: line.variantId }),
  ...(line.productId === null ? {} : { productId: line.productId }),
});

const batch = (input: BatchInput | null) =>
  input === null
    ? {}
    : {
        batch: {
          batchNumber: input.batchNumber,
          expiryDate: input.expiryDate,
          manufacturedDate: input.manufacturedDate,
        },
      };

const serials = (list: readonly string[]) =>
  list.length === 0 ? {} : { serialNumbers: [...list] };

export const outflowLinesJson = (lines: readonly OutflowLine[]) =>
  lines.map((l) => ({
    ...item(l),
    quantityScaled: l.quantity.toString(),
    ...(l.batchId === null ? {} : { batchId: l.batchId }),
    ...serials(l.serialNumbers),
  }));

export const inflowLinesJson = (lines: readonly InflowLine[]) =>
  lines.map((l) => ({
    ...item(l),
    quantityScaled: l.quantity.toString(),
    ...(l.unitCost === null
      ? {}
      : { unitCostMinor: l.unitCost.amount.toString(), currency: l.unitCost.currency.code }),
    ...(l.batchId === null ? {} : { batchId: l.batchId }),
    ...batch(l.batch),
    ...serials(l.serialNumbers),
  }));

export const adjustLinesJson = (lines: readonly AdjustLine[]) =>
  lines.map((l) => ({
    ...item(l),
    kind: l.kind,
    ...(l.delta === null ? {} : { deltaScaled: l.delta.toString() }),
    ...(l.counted === null ? {} : { countedScaled: l.counted.toString() }),
    ...(l.unitCost === null
      ? {}
      : { unitCostMinor: l.unitCost.amount.toString(), currency: l.unitCost.currency.code }),
    ...(l.batchId === null ? {} : { batchId: l.batchId }),
    ...batch(l.batch),
    ...serials(l.serialNumbers),
  }));

export const reserveLinesJson = (lines: readonly ReserveLine[]) =>
  lines.map((l) => ({ ...item(l), quantityScaled: l.quantity.toString() }));

export const returnLinesJson = (lines: readonly ReturnLine[]) =>
  lines.map((l) => ({
    ...item(l),
    quantityScaled: l.quantity.toString(),
    ...serials(l.serialNumbers),
  }));

export const transferLinesJson = (lines: readonly TransferLineInput[]) =>
  lines.map((l) => ({
    ...item(l),
    quantityScaled: l.quantity.toString(),
    ...(l.batchId === null ? {} : { batchId: l.batchId }),
    ...serials(l.serialNumbers),
  }));

export const receiveRequestsJson = (lines: readonly ReceiveRequest[]) =>
  lines.map((l) => ({
    lineId: l.lineId,
    quantityScaled: l.quantity.toString(),
    ...serials(l.serialNumbers),
  }));
