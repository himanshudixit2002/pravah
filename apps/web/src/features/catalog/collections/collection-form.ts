import {
  CATALOG_LIMITS,
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
} from '@pravah/catalog';
import { z } from 'zod';
import type { CollectionOption } from './collection-window';
import {
  dayIn,
  dayOfPickerDate,
  nextDay,
  pickerDateOf,
  startOfDayIn,
} from './zoned-date';

/**
 * The collection editor's form: the visibility window is two calendar days (inclusive) picked in
 * the organization's time zone; the catalog stores it as `[visibleFrom, visibleUntil)` instants.
 */
export const CollectionFormSchema = z
  .object({
    name: z.string().trim().min(1).max(COLLECTION_NAME_MAX_LENGTH),
    description: z.string().max(COLLECTION_DESCRIPTION_MAX_LENGTH),
    isFeatured: z.boolean(),
    from: z.date().nullable(),
    until: z.date().nullable(),
    productIds: z.array(z.string()).max(CATALOG_LIMITS.maxCollectionItems),
  })
  .refine((values) => values.from === null || values.until === null || values.until >= values.from, {
    path: ['until'],
    message: 'CATALOG_INVALID_VISIBILITY_WINDOW',
  });

export type CollectionFormValues = z.input<typeof CollectionFormSchema>;

export function emptyCollectionForm(): CollectionFormValues {
  return { name: '', description: '', isFeatured: false, from: null, until: null, productIds: [] };
}

/** The last instant before `until`, so an exclusive end shows as the day it closes on. */
function lastDayOf(until: string, timeZone: string) {
  return dayIn(new Date(Date.parse(until) - 1).toISOString(), timeZone);
}

export function collectionToForm(collection: CollectionOption, timeZone: string): CollectionFormValues {
  return {
    name: collection.name,
    description: collection.description ?? '',
    isFeatured: collection.isFeatured,
    from: collection.visibleFrom === null ? null : pickerDateOf(dayIn(collection.visibleFrom, timeZone)),
    until: collection.visibleUntil === null ? null : pickerDateOf(lastDayOf(collection.visibleUntil, timeZone)),
    productIds: [...collection.productIds],
  };
}

export interface CollectionWindow {
  readonly visibleFrom: string | null;
  readonly visibleUntil: string | null;
}

/** From the start of the first day to the start of the day after the last one, in the zone. */
export function windowOf(values: Pick<CollectionFormValues, 'from' | 'until'>, timeZone: string): CollectionWindow {
  return {
    visibleFrom: values.from === null ? null : startOfDayIn(dayOfPickerDate(values.from), timeZone),
    visibleUntil:
      values.until === null ? null : startOfDayIn(nextDay(dayOfPickerDate(values.until)), timeZone),
  };
}
