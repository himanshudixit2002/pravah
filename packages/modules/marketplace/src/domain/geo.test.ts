import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { haversineKm, pointOrNull, roundKm, validateGeoPoint } from './geo';

const MUMBAI_CST = { latitude: 18.9398, longitude: 72.8355 };
const PUNE = { latitude: 18.5204, longitude: 73.8567 };
const DELHI = { latitude: 28.6139, longitude: 77.209 };
const MUMBAI = { latitude: 19.076, longitude: 72.8777 };

describe('haversine distance', () => {
  it('matches known city distances', () => {
    expect(roundKm(haversineKm(MUMBAI_CST, PUNE))).toBeCloseTo(117.215, 2);
    expect(Math.round(haversineKm(DELHI, MUMBAI))).toBe(1148);
    // 0.01 degree of longitude at Bengaluru's latitude is about 1.08 km
    const bengaluru = { latitude: 12.9716, longitude: 77.5946 };
    expect(roundKm(haversineKm(bengaluru, { ...bengaluru, longitude: 77.6046 }))).toBe(1.084);
  });

  it('is symmetric, zero on the same point and never above half the circumference', () => {
    const point = fc.record({
      latitude: fc.double({ min: -90, max: 90, noNaN: true }),
      longitude: fc.double({ min: -180, max: 180, noNaN: true }),
    });
    fc.assert(
      fc.property(point, point, (a, b) => {
        expect(haversineKm(a, a)).toBe(0);
        expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 6);
        expect(haversineKm(a, b)).toBeLessThanOrEqual(Math.PI * 6371 + 1e-6);
      }),
    );
  });
});

describe('geo validation', () => {
  it('accepts coordinates in range and refuses the rest', () => {
    expect(validateGeoPoint(PUNE)).toEqual({ ok: true, value: PUNE });
    const badLat = validateGeoPoint({ latitude: 91, longitude: 0 });
    expect(!badLat.ok && badLat.error.details).toMatchObject({ field: 'latitude' });
    const badLng = validateGeoPoint({ latitude: 0, longitude: Number.NaN });
    expect(!badLng.ok && badLng.error.details).toMatchObject({ field: 'longitude' });
  });

  it('pairs coordinates or returns no location', () => {
    expect(pointOrNull(1, 2)).toEqual({ latitude: 1, longitude: 2 });
    expect(pointOrNull(1, null)).toBeNull();
    expect(pointOrNull(null, 2)).toBeNull();
  });
});
