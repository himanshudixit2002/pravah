import { defineError } from '@pravah/kernel';

/**
 * Stable error codes for the marketplace context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 */
export const MarketplaceErrors = {
  BusinessNotFound: defineError('MARKETPLACE_BUSINESS_NOT_FOUND', 'Business not found'),
  ProductNotFound: defineError('MARKETPLACE_PRODUCT_NOT_FOUND', 'Product not found'),
  OfferNotFound: defineError('MARKETPLACE_OFFER_NOT_FOUND', 'Offer not found'),
  CategoryNotFound: defineError('MARKETPLACE_CATEGORY_NOT_FOUND', 'Category not found'),
  AnnouncementNotFound: defineError('MARKETPLACE_ANNOUNCEMENT_NOT_FOUND', 'Announcement not found'),
  AnnouncementNotEditable: defineError(
    'MARKETPLACE_ANNOUNCEMENT_NOT_EDITABLE',
    'Only draft announcements can be edited',
  ),
  SegmentRequired: defineError(
    'MARKETPLACE_SEGMENT_REQUIRED',
    'Pick a customer segment for a targeted message',
  ),
  SegmentNotFound: defineError('MARKETPLACE_SEGMENT_NOT_FOUND', 'Customer segment not found'),
  SegmentCooldown: defineError(
    'MARKETPLACE_SEGMENT_COOLDOWN',
    'This segment received a message less than an hour ago; try again later',
  ),
  ScheduleInPast: defineError('MARKETPLACE_SCHEDULE_IN_PAST', 'Pick a time in the future'),
  ScheduleTooFar: defineError(
    'MARKETPLACE_SCHEDULE_TOO_FAR',
    'Announcements can be scheduled at most 90 days ahead',
  ),
  InvalidHours: defineError('MARKETPLACE_INVALID_HOURS', 'Opening hours are not valid'),
  InvalidTimezone: defineError('MARKETPLACE_INVALID_TIMEZONE', 'Unknown time zone'),
  SearchQueryInvalid: defineError(
    'MARKETPLACE_SEARCH_QUERY_INVALID',
    'Type at least two letters to search',
  ),
  LocationRequired: defineError(
    'MARKETPLACE_LOCATION_REQUIRED',
    'Share your location to sort or filter by distance',
  ),
} as const;

export type MarketplaceErrorCode =
  (typeof MarketplaceErrors)[keyof typeof MarketplaceErrors]['code'];
