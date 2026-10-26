import { defineError } from '@pravah/kernel';

/**
 * Stable error codes for the inventory context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 * `INSUFFICIENT_STOCK` carries no module prefix on purpose: sales and orders surface it from
 * inside their own functions (`inventory_issue`, `inventory_reserve`) and map it by that name.
 */
export const InventoryErrors = {
  InsufficientStock: defineError(
    'INSUFFICIENT_STOCK',
    'Not enough stock of this item at this location',
  ),
  LocationNotFound: defineError('INVENTORY_LOCATION_NOT_FOUND', 'Location not found'),
  VariantNotFound: defineError('INVENTORY_VARIANT_NOT_FOUND', 'Product or variant not found'),
  NotTracked: defineError('INVENTORY_NOT_TRACKED', 'Stock is not tracked for this item'),
  UnitMismatch: defineError(
    'INVENTORY_UNIT_MISMATCH',
    'The quantity unit does not match the product unit',
  ),
  InvalidQuantity: defineError(
    'INVENTORY_INVALID_QUANTITY',
    'Enter a positive quantity with at most three decimals',
  ),
  ReasonRequired: defineError('INVENTORY_REASON_REQUIRED', 'Give a reason for this adjustment'),
  ReferenceInvalid: defineError(
    'INVENTORY_REFERENCE_INVALID',
    'This document type cannot be used for this stock operation',
  ),
  BatchNotFound: defineError('INVENTORY_BATCH_NOT_FOUND', 'Batch not found'),
  BatchInsufficient: defineError('INVENTORY_BATCH_INSUFFICIENT', 'Not enough stock in this batch'),
  BatchMismatch: defineError(
    'INVENTORY_BATCH_MISMATCH',
    'This batch number already exists with a different expiry date',
  ),
  SerialNotFound: defineError('INVENTORY_SERIAL_NOT_FOUND', 'Serial number not found'),
  SerialUnavailable: defineError(
    'INVENTORY_SERIAL_UNAVAILABLE',
    'This serial number is not available for this operation',
  ),
  SerialExists: defineError('INVENTORY_SERIAL_EXISTS', 'This serial number is already registered'),
  SerialCountMismatch: defineError(
    'INVENTORY_SERIAL_COUNT_MISMATCH',
    'Give exactly one serial number per unit',
  ),
  TransferNotFound: defineError('INVENTORY_TRANSFER_NOT_FOUND', 'Transfer not found'),
  TransferSameLocation: defineError(
    'INVENTORY_TRANSFER_SAME_LOCATION',
    'Choose two different locations',
  ),
  TransferLineNotFound: defineError(
    'INVENTORY_TRANSFER_LINE_NOT_FOUND',
    'This line is not part of the transfer',
  ),
  TransferOverReceipt: defineError(
    'INVENTORY_TRANSFER_OVER_RECEIPT',
    'You cannot receive more than is still in transit',
  ),
  ReturnExceedsIssue: defineError(
    'INVENTORY_RETURN_EXCEEDS_ISSUE',
    'You cannot return more than was issued',
  ),
} as const;

export type InventoryErrorCode = (typeof InventoryErrors)[keyof typeof InventoryErrors]['code'];
