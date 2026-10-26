import { defineHandler, type EventHandler } from '@pravah/events';
import { asId } from '@pravah/kernel';
import { aggregateOf } from '../../domain/rating';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'ratings'>;

/**
 * Rating aggregates. reviews announces the new numbers of a business or product after every post,
 * edit, deletion and moderation; they are copied onto `business_ratings`, the directory card and
 * the product's public copy. The average is derived from the histogram (exact), and an older
 * announcement (redelivery, late retry) never replaces a newer one.
 */
export function ratingAggregateChangedHandler(deps: Deps): EventHandler<'RatingAggregateChanged'> {
  return defineHandler({
    name: 'marketplace.ratingAggregateChanged',
    event: 'RatingAggregateChanged',
    handle: (event) =>
      deps.ratings.apply({
        organizationId: asId<'OrganizationId'>(event.payload.organizationId),
        subjectType: event.payload.subjectType,
        subjectId: event.payload.subjectId,
        aggregate: aggregateOf(event.payload.histogram),
        changedAt: new Date(event.payload.changedAt),
      }),
  });
}
