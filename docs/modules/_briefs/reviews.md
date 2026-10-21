# reviews brief

Wave 3 · `@pravah/reviews` · migration `20261021030400_reviews.sql` · pgTAP `supabase/tests/reviews.sql` · LLD `docs/modules/reviews.md` · ADR range 0120 (shared with files: use 0120 only if needed, else none)

## Scope (SPEC: Reviews and ratings; Moderation (reporting side))

Customers review businesses and products (1-5 stars, title, body, up to 5 photo file ids); a review linked to an invoice (customer's own, from that business, within 90 days) gets a verified-purchase badge; one review per customer per subject (editable within 30 days, edits keep history); business replies (one reply, editable); reporting a review (creates a platform-admin moderation case through its `ReportContent` API port, or directly insert via your own `review_reports` + emit nothing; choose: call platform-admin's `ReportContent` use case through its public API), moderation actions (`ReviewModerated` event consumed from platform-admin: hide/remove), cached rating aggregates per business and per product (count, average to 2 decimals, histogram) recomputed by trigger on insert/update/delete of visible reviews, helpful votes, public listing with sort (recent, highest, lowest, most helpful) and keyset pagination, customer-side "reviews I wrote".

## Depends on

Foundation, customers (customer-user link), catalog (product ids), sales (invoice ownership check via `@pravah/sales` query: invoice belongs to customer linked to user), platform-admin (`ReportContent`). Consumed by: marketplace (aggregates via events `ReviewPosted`/`ReviewModerated`), web/mobile.

## Public API (minimum)

- Domain: `Review` aggregate (status visible|hidden|removed; verified flag; edit window; invariants), `Reply`, `RatingAggregate` (pure `recompute(ratings[])` property-tested: average within [1,5], histogram sums to count), `HelpfulVote`.
- Use cases: `PostReview` (emits `ReviewPosted`), `EditReview`, `DeleteOwnReview`, `ReplyToReview` (`review.reply`), `ReportReview`, `VoteHelpful`, `ListReviewsForSubject` (public), `GetAggregate`, `ListMyReviews`, handler `ReviewModerated` → status.
- Contracts: `PostReviewInput`, `ReviewDto` (author masked name "Priya M.", verified badge), `AggregateDto`.

## Tables

`reviews` (id, organization_id, subject_type business|product, subject_id, user_id, customer_id, rating smallint check 1..5, title, body, photo_file_ids uuid[], invoice_id, verified_purchase bool, status, edited_at, edit_history jsonb, helpful_count, version, audit; unique (subject_type, subject_id, user_id) where status <> 'removed'), `review_replies` (review_id pk, organization_id, body, replied_by, replied_at, edited_at), `review_votes` (review_id, user_id, pk), `rating_aggregates` (subject_type, subject_id, organization_id, count, average numeric(3,2), histogram jsonb, updated_at, pk (subject_type, subject_id)) maintained by trigger.

## RLS

Public (anon) select on visible reviews/replies/aggregates; authors update own within window (enforced by function); `review.reply` for replies; votes owner.

## SQL functions

`reviews_post(...)` (verifies invoice ownership for the badge by querying `invoices` + `customers` join on `user_id`; one per subject), `reviews_edit`, `reviews_reply`, `reviews_vote`, trigger `reviews_refresh_aggregate`.

## Tests

Aggregate property, edit window with FixedClock, verified badge rules, masked author, sort orders, handler. pgTAP: anon reads visible only, isolation for replies, unique per subject, aggregate trigger math, verified badge requires owned invoice.
