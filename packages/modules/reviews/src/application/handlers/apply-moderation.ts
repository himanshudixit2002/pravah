import { defineHandler, type EventHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import { type ReviewId } from '../../domain/types';
import { type ReviewsDeps } from '../deps';

/**
 * platform-admin decides a report and publishes `ReviewModerated`: `hidden` hides the review,
 * `removed` removes it, `approved` (a dismissed report) restores a hidden one. Redelivery and
 * out-of-order delivery are harmless (the aggregate's transition is idempotent and a removed review
 * stays removed); an unknown review or one of another organization is logged and skipped, since
 * retrying would never succeed. The rating aggregate follows through the trigger.
 */
export function applyModerationHandler(
  deps: Pick<ReviewsDeps, 'reviews'>,
): EventHandler<'ReviewModerated'> {
  return defineHandler({
    name: 'reviews.applyModeration',
    event: 'ReviewModerated',
    async handle(event, context) {
      const { reviewId, organizationId, action, reason, moderatedBy } = event.payload;
      const found = await deps.reviews.findById(reviewId as ReviewId);
      if (!found.ok) return found;
      const review = found.value;
      if (review?.props.organizationId !== organizationId) {
        context.logger.warn('ReviewModerated for an unknown review; skipped', {
          reviewId,
          organizationId,
        });
        return ok();
      }
      const moderated = review.moderate(action, reason, moderatedBy, new Date(event.occurredAt));
      if (!moderated.ok) return moderated;
      if (!moderated.value.changed) return ok();
      const saved = await deps.reviews.saveModeration(review);
      return saved.ok ? ok() : saved;
    },
  });
}
