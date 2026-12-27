import { type DeliveryAddress } from './address';

export const SERVICE_AREA_KINDS = ['pincode', 'city'] as const;
export type ServiceAreaKind = (typeof SERVICE_AREA_KINDS)[number];

/** One entry of the storefront's service-area list (marketplace storefront settings). */
export interface ServiceArea {
  readonly kind: ServiceAreaKind;
  /** Six-digit PIN code, or a city name (compared case-insensitively). */
  readonly value: string;
}

/** Delivery within `km` of a point (the fulfilling branch), straight-line distance. */
export interface ServiceRadius {
  readonly latitude: number;
  readonly longitude: number;
  readonly km: number;
}

export type ServiceAreaVerdict =
  | { readonly served: true; readonly matchedBy: 'unrestricted' | 'pincode' | 'city' | 'radius' }
  | { readonly served: false; readonly reason: 'not_listed' | 'too_far' | 'location_needed' };

const EARTH_RADIUS_KM = 6371.0088;

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in kilometres (haversine), the formula the directory search also uses. */
export function haversineKm(
  a: { readonly latitude: number; readonly longitude: number },
  b: { readonly latitude: number; readonly longitude: number },
): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function normalizeCity(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The service-area rule: with no list and no radius the business delivers anywhere; otherwise an
 * address is served when its PIN code or city is listed, or when it lies inside the radius.
 */
export function checkServiceArea(
  areas: readonly ServiceArea[],
  radius: ServiceRadius | null,
  address: Pick<DeliveryAddress, 'pincode' | 'city' | 'latitude' | 'longitude'>,
): ServiceAreaVerdict {
  if (areas.length === 0 && radius === null) return { served: true, matchedBy: 'unrestricted' };
  if (areas.some((a) => a.kind === 'pincode' && a.value.trim() === address.pincode)) {
    return { served: true, matchedBy: 'pincode' };
  }
  const city = normalizeCity(address.city);
  if (areas.some((a) => a.kind === 'city' && normalizeCity(a.value) === city)) {
    return { served: true, matchedBy: 'city' };
  }
  if (radius !== null) {
    if (address.latitude === null || address.longitude === null) {
      return { served: false, reason: 'location_needed' };
    }
    const distance = haversineKm(radius, {
      latitude: address.latitude,
      longitude: address.longitude,
    });
    return distance <= radius.km
      ? { served: true, matchedBy: 'radius' }
      : { served: false, reason: 'too_far' };
  }
  return { served: false, reason: 'not_listed' };
}
