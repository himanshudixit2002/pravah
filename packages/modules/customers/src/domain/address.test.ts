import { asId } from '@pravah/kernel';
import { WELL_KNOWN } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { createAddress, type CreateAddressInput } from './address';

const base: CreateAddressInput = {
  id: asId('a0000000-0000-4000-8000-000000000001'),
  customerId: WELL_KNOWN.customer1,
  organizationId: WELL_KNOWN.organizationA,
  actorId: WELL_KNOWN.ownerA,
  now: new Date('2026-04-01T00:00:00.000Z'),
  line1: ' 12,  MG Road ',
  city: 'Pune',
  pincode: '411001',
  stateCode: '27',
};

describe('createAddress', () => {
  it('normalises a valid Indian address', () => {
    const r = createAddress({
      ...base,
      label: 'Home',
      latitude: 18.52,
      longitude: 73.85,
      isDefault: true,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({
      line1: '12, MG Road',
      line2: null,
      city: 'Pune',
      stateCode: '27',
      pincode: '411001',
      country: 'IN',
      isDefault: true,
      label: 'Home',
    });
  });

  it('rejects bad fields', () => {
    const codes = [
      createAddress({ ...base, line1: ' ' }),
      createAddress({ ...base, city: '' }),
      createAddress({ ...base, pincode: '0123' }),
      createAddress({ ...base, stateCode: 'MH' }),
      createAddress({ ...base, country: 'India' }),
      createAddress({ ...base, latitude: 10 }),
      createAddress({ ...base, latitude: 100, longitude: 10 }),
      createAddress({ ...base, latitude: 10, longitude: 200 }),
      createAddress({ ...base, label: 'x'.repeat(41) }),
      createAddress({ ...base, line2: 'x'.repeat(201) }),
      createAddress({ ...base, country: 'US', pincode: 'x'.repeat(21) }),
    ];
    for (const r of codes) expect(!r.ok && r.error.code).toBe('CUSTOMER_ADDRESS_INVALID');
    expect(createAddress({ ...base, country: 'us', pincode: 'SW1A 1AA', stateCode: null }).ok).toBe(
      true,
    );
  });
});
