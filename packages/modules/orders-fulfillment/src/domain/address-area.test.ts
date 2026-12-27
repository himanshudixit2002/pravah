import { describe, expect, it } from 'vitest';
import { createDeliveryAddress } from './address';
import { checkServiceArea, haversineKm } from './service-area';
import { anAddress } from './testing/fixtures';

describe('createDeliveryAddress', () => {
  it('normalises text, phone and PIN code', () => {
    const result = createDeliveryAddress(
      anAddress({ name: '  Asha   Rao ', pincode: '400 001', line2: '  ' }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({
        name: 'Asha Rao',
        phone: '+919876543210',
        pincode: '400001',
        line2: null,
        stateCode: '27',
      });
    }
  });

  it.each([
    [{ name: ' ' }, 'name'],
    [{ phone: '12345' }, 'phone'],
    [{ line1: '' }, 'line1'],
    [{ city: '' }, 'city'],
    [{ pincode: '012345' }, 'pincode'],
    [{ stateCode: 'MH' }, 'stateCode'],
    [{ latitude: 18.9 }, 'latitude'],
    [{ latitude: 95, longitude: 72 }, 'latitude'],
    [{ latitude: 18, longitude: 190 }, 'longitude'],
    [{ landmark: 'x'.repeat(201) }, 'landmark'],
  ])('refuses %o', (patch, field) => {
    const result = createDeliveryAddress(anAddress(patch));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('ORDER_ADDRESS_INVALID');
      expect(result.error.details).toMatchObject({ field });
    }
  });
});

describe('service area', () => {
  const address = { pincode: '400001', city: 'Mumbai', latitude: null, longitude: null };

  it('serves everywhere without a list or radius', () => {
    expect(checkServiceArea([], null, address)).toEqual({
      served: true,
      matchedBy: 'unrestricted',
    });
  });

  it('matches listed PIN codes and cities (case-insensitive)', () => {
    expect(checkServiceArea([{ kind: 'pincode', value: '400001' }], null, address)).toMatchObject({
      matchedBy: 'pincode',
    });
    expect(checkServiceArea([{ kind: 'city', value: ' mumbai ' }], null, address)).toMatchObject({
      matchedBy: 'city',
    });
    expect(checkServiceArea([{ kind: 'pincode', value: '110001' }], null, address)).toEqual({
      served: false,
      reason: 'not_listed',
    });
  });

  it('uses the radius around the branch, asking for a location when it has none', () => {
    const radius = { latitude: 18.9388, longitude: 72.8354, km: 5 };
    expect(checkServiceArea([], radius, address)).toEqual({
      served: false,
      reason: 'location_needed',
    });
    const near = { ...address, pincode: '400020', latitude: 18.9322, longitude: 72.8264 };
    expect(checkServiceArea([], radius, near)).toEqual({ served: true, matchedBy: 'radius' });
    const far = { ...address, pincode: '411001', latitude: 18.5204, longitude: 73.8567 };
    expect(checkServiceArea([], radius, far)).toEqual({ served: false, reason: 'too_far' });
  });

  it('measures great-circle distances', () => {
    const mumbai = { latitude: 19.076, longitude: 72.8777 };
    const pune = { latitude: 18.5204, longitude: 73.8567 };
    expect(haversineKm(mumbai, pune)).toBeGreaterThan(115);
    expect(haversineKm(mumbai, pune)).toBeLessThan(125);
    expect(haversineKm(mumbai, mumbai)).toBe(0);
  });
});
