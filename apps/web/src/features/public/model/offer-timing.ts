export type OfferTiming = 'upcoming' | 'live' | 'ended';

/** Where an offer stands at `now`; the page's countdown then keeps time in the browser. */
export function offerTiming(offer: { readonly startsAt: string; readonly endsAt: string | null }, now: Date): OfferTiming {
  if (Date.parse(offer.startsAt) > now.getTime()) return 'upcoming';
  if (offer.endsAt !== null && Date.parse(offer.endsAt) <= now.getTime()) return 'ended';
  return 'live';
}
