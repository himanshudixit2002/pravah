import { Phone } from '@pravah/kernel';
import { type GeoPoint, type LocationView } from './types';

/**
 * Links behind the storefront's contact buttons. Phone numbers go through the kernel `Phone`
 * (Indian numbers without a country code are assumed +91), so `tel:` and WhatsApp links always carry
 * a dialable international number; an unparseable number yields no link rather than a broken one.
 */

function e164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const phone = Phone.create(raw);
  return phone.ok ? phone.value.e164 : null;
}

/** `tel:+919876543210`. */
export function telHref(raw: string | null | undefined): string | null {
  const number = e164(raw);
  return number ? `tel:${number}` : null;
}

/** `https://wa.me/919876543210?text=...` (wa.me wants the number without the plus sign). */
export function whatsappHref(raw: string | null | undefined, message?: string): string | null {
  const number = e164(raw);
  if (!number) return null;
  const base = `https://wa.me/${number.slice(1)}`;
  const text = message?.trim();
  return text ? `${base}?${new URLSearchParams({ text }).toString()}` : base;
}

/** One-line postal address of a location, skipping empty parts. */
export function formatAddress(location: Pick<LocationView, 'line1' | 'line2' | 'city' | 'state' | 'postalCode'>): string {
  const cityLine = [location.city, location.state].filter(Boolean).join(', ');
  const withPin = [cityLine, location.postalCode].filter(Boolean).join(' ');
  return [location.line1, location.line2, withPin].filter(Boolean).join(', ');
}

/**
 * Google Maps directions to the coordinates when known (exact), else to the address text. Opens the
 * Maps app on phones and the website elsewhere.
 */
export function directionsHref(target: { readonly location: GeoPoint | null; readonly address: string }): string | null {
  const destination = target.location
    ? `${target.location.latitude},${target.location.longitude}`
    : target.address.trim();
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination }).toString()}`;
}

/** `geo:` URI (RFC 5870) for "open in my maps app"; needs coordinates. */
export function geoHref(location: GeoPoint | null, label?: string): string | null {
  if (!location) return null;
  const point = `${location.latitude},${location.longitude}`;
  const query = label?.trim() ? `${point}(${encodeURIComponent(label.trim())})` : point;
  return `geo:${point}?q=${query}`;
}

/** `mailto:` for a plausible address only. */
export function mailtoHref(email: string | null | undefined): string | null {
  const value = email?.trim();
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? `mailto:${value}` : null;
}

/** External websites must be http(s); anything else (javascript:, data:) is dropped. */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
