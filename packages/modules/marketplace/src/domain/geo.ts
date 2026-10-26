import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { invalid } from './validation';

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** Mean Earth radius; `app.marketplace_distance_km` uses the same constant. */
export const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine). */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distances shown to people and carried in cursors: kilometres with three decimals (metres). */
export function roundKm(km: number): number {
  return Math.round(km * 1000) / 1000;
}

export function validateGeoPoint(point: GeoPoint): Result<GeoPoint, DomainError> {
  const { latitude, longitude } = point;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return err(invalid('latitude', 'must be between -90 and 90'));
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return err(invalid('longitude', 'must be between -180 and 180'));
  }
  return ok({ latitude, longitude });
}

/** Coordinates come in pairs; one without the other is no location. */
export function pointOrNull(latitude: number | null, longitude: number | null): GeoPoint | null {
  return latitude === null || longitude === null ? null : { latitude, longitude };
}
