import { asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { applySerialAction, canApplySerial, normalizeSerials, type SerialRecord } from './serial';
import {
  FIXTURE_NOW,
  FIXTURE_ORG,
  LOCATION_MAIN,
  LOCATION_WAREHOUSE,
  VARIANT_PHONE,
  VARIANT_TEA,
  units,
} from './testing/fixtures';

const record: SerialRecord = {
  id: asId<'SerialId'>('99999999-0000-4000-8000-000000000001'),
  organizationId: FIXTURE_ORG,
  variantId: VARIANT_PHONE,
  serial: 'IMEI-1',
  status: 'in_stock',
  locationId: LOCATION_MAIN,
  batchId: null,
  movementId: null,
  updatedAt: FIXTURE_NOW,
};
const change = {
  variantId: VARIANT_PHONE,
  locationId: LOCATION_MAIN,
  movementId: null,
  at: FIXTURE_NOW,
};

describe('serial numbers', () => {
  it('needs exactly one unique serial per whole unit when serials are given', () => {
    expect(normalizeSerials([], units(3))).toEqual({ ok: true, value: [] });
    expect(normalizeSerials([' A ', 'B'], units(2))).toEqual({ ok: true, value: ['A', 'B'] });
    const count = normalizeSerials(['A'], units(2));
    expect(!count.ok && count.error.code).toBe('INVENTORY_SERIAL_COUNT_MISMATCH');
    const fraction = normalizeSerials(['A'], 1500n);
    expect(!fraction.ok && fraction.error.code).toBe('INVENTORY_SERIAL_COUNT_MISMATCH');
    const dup = normalizeSerials(['A', 'A'], units(2));
    expect(!dup.ok && dup.error.code).toBe('VALIDATION_FAILED');
    const blank = normalizeSerials([' '], units(1));
    expect(!blank.ok && blank.error.code).toBe('VALIDATION_FAILED');
  });

  it('walks the status machine: sold, returned, sold again', () => {
    const sold = applySerialAction(record, 'issue', change);
    expect(sold.ok && sold.value).toMatchObject({ status: 'sold', locationId: null });
    if (!sold.ok) return;
    const returned = applySerialAction(sold.value, 'return', {
      ...change,
      locationId: LOCATION_WAREHOUSE,
    });
    expect(returned.ok && returned.value).toMatchObject({
      status: 'returned',
      locationId: LOCATION_WAREHOUSE,
    });
    if (!returned.ok) return;
    expect(
      applySerialAction(returned.value, 'issue', { ...change, locationId: LOCATION_WAREHOUSE }).ok,
    ).toBe(true);
  });

  it('moves units in transit and writes them off', () => {
    const moving = applySerialAction(record, 'dispatch', change);
    expect(moving.ok && moving.value.status).toBe('transferred');
    if (!moving.ok) return;
    const arrived = applySerialAction(moving.value, 'receive', {
      ...change,
      locationId: LOCATION_WAREHOUSE,
    });
    expect(arrived.ok && arrived.value).toMatchObject({
      status: 'in_stock',
      locationId: LOCATION_WAREHOUSE,
    });
    expect(applySerialAction(record, 'write_off', change).ok).toBe(true);
  });

  it('refuses wrong status, wrong location and wrong variant', () => {
    const elsewhere = applySerialAction(record, 'issue', {
      ...change,
      locationId: LOCATION_WAREHOUSE,
    });
    expect(!elsewhere.ok && elsewhere.error.code).toBe('INVENTORY_SERIAL_UNAVAILABLE');
    expect(applySerialAction(record, 'return', change).ok).toBe(false);
    expect(applySerialAction(record, 'issue', { ...change, variantId: VARIANT_TEA }).ok).toBe(
      false,
    );
    expect(canApplySerial('sold', 'issue')).toBe(false);
    expect(canApplySerial('written_off', 'receive')).toBe(false);
    expect(canApplySerial('transferred', 'receive')).toBe(true);
  });
});
