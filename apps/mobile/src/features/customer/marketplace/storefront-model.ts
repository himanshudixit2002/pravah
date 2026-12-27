import {
  WEEKDAYS,
  type OpeningHours,
  type StorefrontContact,
  type StorefrontLocation,
  type Weekday,
} from '../data/marketplace';

export interface ContactActions {
  readonly call: string | null;
  readonly whatsapp: string | null;
  readonly directions: string | null;
}

/** Digits of an E.164 number without the plus ("+919876543210" → "919876543210"). */
function digits(phone: string): string {
  return phone.replace(/\D/g, '');
}

/**
 * Links for the storefront's buttons: the dialler, a WhatsApp chat (wa.me takes the number without
 * "+") and directions (the Google Maps URL opens the installed maps app on Android and iOS).
 */
export function contactActions(
  contact: StorefrontContact,
  location: StorefrontLocation | null,
  businessName: string,
): ContactActions {
  const whatsappNumber = contact.whatsapp ?? contact.phone;
  let directions: string | null = null;
  if (location !== null) {
    const destination =
      location.latitude !== null && location.longitude !== null
        ? `${location.latitude},${location.longitude}`
        : `${businessName}, ${location.addressLine}${location.city === null ? '' : `, ${location.city}`}`;
    directions = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  }
  return {
    call: contact.phone === null ? null : `tel:${contact.phone}`,
    whatsapp:
      whatsappNumber === null || digits(whatsappNumber).length < 10
        ? null
        : `https://wa.me/${digits(whatsappNumber)}`,
    directions,
  };
}

/** The weekday of an instant in a zone (the business's opening hours are local). */
export function weekdayIn(epochMs: number, timeZone: string): Weekday {
  let short: string;
  try {
    short = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(new Date(epochMs));
  } catch {
    short = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(new Date(epochMs));
  }
  const day = short.slice(0, 3).toLowerCase();
  return WEEKDAYS.find((weekday) => weekday === day) ?? 'mon';
}

/** Today's opening windows, in order. */
export function hoursFor(hours: readonly OpeningHours[], day: Weekday): OpeningHours[] {
  return hours.filter((window) => window.day === day).sort((a, b) => a.opens.localeCompare(b.opens));
}

/** The week in Monday-first order, one entry per day (empty windows = closed). */
export function weekHours(
  hours: readonly OpeningHours[],
): { readonly day: Weekday; readonly windows: OpeningHours[] }[] {
  return WEEKDAYS.map((day) => ({ day, windows: hoursFor(hours, day) }));
}
