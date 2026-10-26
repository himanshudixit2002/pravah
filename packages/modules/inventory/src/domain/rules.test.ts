import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isExpired,
  isIsoDate,
  isoDate,
  mergeBatch,
  validateBatchInput,
  type Batch,
} from './batch';
import { decideLowStock, effectiveReorderLevel } from './low-stock';
import { isOutbound, signFits, valueDelta } from './movement';
import {
  validateCount,
  validateDelta,
  validateLineCount,
  validateQuantity,
  validateReason,
  validateUnitCost,
} from './quantity';
import {
  RETURN_ORIGINAL,
  isIssueReferenceType,
  isReceiptReferenceType,
  isReservationReferenceType,
  isReturnReferenceType,
  issueMovementType,
  receiptMovementType,
  sameReference,
} from './references';
import {
  applySettingsPatch,
  defaultSettings,
  effectiveAllowNegative,
  isValuationMethod,
} from './settings';
import { BATCH_EARLY, FIXTURE_NOW, FIXTURE_ORG, VARIANT_TEA, units } from './testing/fixtures';

describe('quantities, costs and reasons', () => {
  it('accepts positive quantities within the cap', () => {
    expect(validateQuantity(1n).ok).toBe(true);
    expect(validateQuantity(0n).ok).toBe(false);
    expect(validateQuantity(-5n).ok).toBe(false);
    expect(validateQuantity(1_000_000_000_001n).ok).toBe(false);
    expect(validateCount(0n).ok).toBe(true);
    expect(validateCount(-1n).ok).toBe(false);
    expect(validateDelta(-units(2)).ok).toBe(true);
    expect(validateDelta(0n).ok).toBe(false);
    expect(validateUnitCost(0n).ok).toBe(true);
    expect(validateUnitCost(-1n).ok).toBe(false);
    expect(validateLineCount(0).ok).toBe(false);
    expect(validateLineCount(201).ok).toBe(false);
    expect(validateLineCount(200).ok).toBe(true);
  });

  it('requires a reason of at most 500 characters', () => {
    expect(validateReason('  broken seal ')).toEqual({ ok: true, value: 'broken seal' });
    const missing = validateReason('   ');
    expect(!missing.ok && missing.error.code).toBe('INVENTORY_REASON_REQUIRED');
    expect(validateReason(null).ok).toBe(false);
    expect(validateReason('x'.repeat(501)).ok).toBe(false);
  });
});

describe('batches', () => {
  const batch: Batch = {
    id: BATCH_EARLY,
    organizationId: FIXTURE_ORG,
    variantId: VARIANT_TEA,
    batchNumber: 'B-01',
    expiryDate: '2026-06-30',
    manufacturedDate: null,
    unitCost: 1000n,
    createdAt: FIXTURE_NOW,
  };

  it('validates numbers and calendar dates', () => {
    expect(
      validateBatchInput({ batchNumber: ' L1 ', expiryDate: '2026-02-28', manufacturedDate: null }),
    ).toEqual({
      ok: true,
      value: { batchNumber: 'L1', expiryDate: '2026-02-28', manufacturedDate: null },
    });
    expect(
      validateBatchInput({ batchNumber: '', expiryDate: null, manufacturedDate: null }).ok,
    ).toBe(false);
    expect(
      validateBatchInput({ batchNumber: 'L', expiryDate: '2026-02-30', manufacturedDate: null }).ok,
    ).toBe(false);
    expect(
      validateBatchInput({
        batchNumber: 'L',
        expiryDate: '2026-01-01',
        manufacturedDate: '2026-02-01',
      }).ok,
    ).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
  });

  it('computes expiry with UTC calendar dates', () => {
    expect(isoDate(new Date('2026-04-01T23:30:00Z'))).toBe('2026-04-01');
    expect(daysBetween('2026-04-01', '2026-04-11')).toBe(10);
    expect(daysBetween('2026-04-11', '2026-04-01')).toBe(-10);
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
    expect(isExpired('2026-03-31', '2026-04-01')).toBe(true);
    expect(isExpired('2026-04-01', '2026-04-01')).toBe(false);
    expect(isExpired(null, '2026-04-01')).toBe(false);
  });

  it('fills missing dates on an existing batch and refuses a conflicting expiry', () => {
    const filled = mergeBatch(
      { ...batch, expiryDate: null },
      {
        batchNumber: 'B-01',
        expiryDate: '2026-07-01',
        manufacturedDate: '2026-01-01',
      },
    );
    expect(filled.ok && filled.value).toMatchObject({
      expiryDate: '2026-07-01',
      manufacturedDate: '2026-01-01',
    });
    const conflict = mergeBatch(batch, {
      batchNumber: 'B-01',
      expiryDate: '2026-07-01',
      manufacturedDate: null,
    });
    expect(!conflict.ok && conflict.error.code).toBe('INVENTORY_BATCH_MISMATCH');
    expect(
      mergeBatch(batch, { batchNumber: 'B-01', expiryDate: null, manufacturedDate: null }).ok,
    ).toBe(true);
  });
});

describe('low stock', () => {
  it('prefers the location override over the catalog level', () => {
    expect(effectiveReorderLevel(units(2), units(5))).toBe(units(2));
    expect(effectiveReorderLevel(null, units(5))).toBe(units(5));
    expect(effectiveReorderLevel(null, null)).toBeNull();
  });

  it('opens once at or below the level and clears above it', () => {
    expect(decideLowStock(units(5), units(5), false)).toBe('open');
    expect(decideLowStock(units(4), units(5), true)).toBe('none');
    expect(decideLowStock(units(6), units(5), true)).toBe('clear');
    expect(decideLowStock(units(6), units(5), false)).toBe('none');
    expect(decideLowStock(0n, null, true)).toBe('clear');
    expect(decideLowStock(0n, null, false)).toBe('none');
  });
});

describe('settings', () => {
  it('defaults to weighted average with negative stock allowed', () => {
    expect(defaultSettings(FIXTURE_ORG)).toEqual({
      organizationId: FIXTURE_ORG,
      valuationMethod: 'weighted_average',
      allowNegativeStock: true,
      expiryAlertDays: 30,
      version: 0,
    });
  });

  it('patches and validates the expiry horizon', () => {
    const patched = applySettingsPatch(defaultSettings(FIXTURE_ORG), {
      valuationMethod: 'fifo',
      allowNegativeStock: false,
      expiryAlertDays: 60,
    });
    expect(patched.ok && patched.value).toMatchObject({
      valuationMethod: 'fifo',
      allowNegativeStock: false,
      expiryAlertDays: 60,
      version: 0,
    });
    expect(applySettingsPatch(defaultSettings(FIXTURE_ORG), { expiryAlertDays: 0 }).ok).toBe(false);
    expect(applySettingsPatch(defaultSettings(FIXTURE_ORG), { expiryAlertDays: 1.5 }).ok).toBe(
      false,
    );
    expect(isValuationMethod('fifo')).toBe(true);
    expect(isValuationMethod('lifo')).toBe(false);
  });

  it('lets a caller tighten but never loosen the negative-stock policy', () => {
    expect(effectiveAllowNegative({ allowNegativeStock: true }, null)).toBe(true);
    expect(effectiveAllowNegative({ allowNegativeStock: true }, true)).toBe(true);
    expect(effectiveAllowNegative({ allowNegativeStock: true }, false)).toBe(false);
    expect(effectiveAllowNegative({ allowNegativeStock: false }, true)).toBe(false);
    expect(effectiveAllowNegative({ allowNegativeStock: false }, null)).toBe(false);
  });
});

describe('references and movements', () => {
  it('classifies reference types and maps them to movement types', () => {
    expect(isIssueReferenceType('invoice')).toBe(true);
    expect(isIssueReferenceType('credit_note')).toBe(false);
    expect(isReceiptReferenceType('opening')).toBe(true);
    expect(isReturnReferenceType('invoice_void')).toBe(true);
    expect(isReservationReferenceType('order')).toBe(true);
    expect(isReservationReferenceType(42)).toBe(false);
    expect(issueMovementType('invoice')).toBe('sale');
    expect(issueMovementType('order')).toBe('sale');
    expect(issueMovementType('prize')).toBe('prize');
    expect(receiptMovementType('goods_receipt')).toBe('purchase');
    expect(receiptMovementType('opening')).toBe('opening');
    expect(RETURN_ORIGINAL).toEqual({
      credit_note: 'invoice',
      invoice_void: 'invoice',
      order_return: 'order',
    });
    expect(sameReference({ type: 'invoice', id: 'a' }, { type: 'invoice', id: 'a' })).toBe(true);
    expect(sameReference({ type: 'invoice', id: 'a' }, null)).toBe(false);
  });

  it('knows which signs each movement type may carry', () => {
    expect(signFits('sale', -1n)).toBe(true);
    expect(signFits('sale', 1n)).toBe(false);
    expect(signFits('purchase', 1n)).toBe(true);
    expect(signFits('adjustment', -1n)).toBe(true);
    expect(signFits('adjustment', 0n)).toBe(false);
    expect(isOutbound({ quantity: -1n })).toBe(true);
    expect(valueDelta({ quantity: -1n, totalCost: 50n })).toBe(-50n);
    expect(valueDelta({ quantity: 1n, totalCost: 50n })).toBe(50n);
  });
});
