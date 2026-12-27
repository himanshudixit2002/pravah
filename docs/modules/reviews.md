# reviews

Wave 3 · `@pravah/reviews` · migration `20261021030400_reviews.sql` · pgTAP `supabase/tests/reviews.sql` · no ADR of its own (it follows [ADR-0075](../adr/0075-customer-merge-repoints-references-owners-fold-aggregates.md) for merges)

## Responsibilities

Customer reviews and ratings of businesses and their products (SPEC "Reviews and ratings", and the reporting side of "Moderation"):

- customers review a business or one of its products: 1-5 stars, an optional title and body, up to five of their own photos;
- a review linked to an invoice (the reviewer's own, from that business, issued within 90 days, for a product review one that sold the product) carries the **verified-purchase** badge;
- one live review per reviewer and subject, editable by its author for 30 days (at most ten edits), every edit kept; the author can delete it at any time;
- the business answers once (`review.reply`), and may edit its answer;
- anyone reports a published review to the platform moderators through platform-admin's `ReportContent`; moderation decisions come back as `ReviewModerated` and hide, restore or remove the review;
- helpful votes, one per user and review;
- cached rating aggregates per business and per product (count, average to two decimals, per-star histogram), recomputed by trigger whenever the visible reviews change, announced with `RatingAggregateChanged`;
- the public listing (recent, highest, lowest, most helpful; keyset pages), "reviews I wrote", and the business's reviews page.

Nobody outside the review's author and the reviewed business ever sees who wrote a review: public reads return the author's name masked ("Priya M.") and no account, customer or invoice ids. It does not own invoices (sales), customer records (customers), products (catalog), photo storage (files) or moderation cases (platform-admin).

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `Review` (aggregate) | id, organizationId, subjectType `business`\|`product`, subjectId, userId, customerId, rating, title, body, photoFileIds, invoiceId, verifiedPurchase, status, removedReason, moderation fields, editedAt, editHistory, helpfulCount, version, postedAt | A business review's subject is the organization itself; a product review's product belongs to the same organization (composite foreign key). Rating is a whole number 1-5; title ≤ 120 and body ≤ 4000 characters (code points, so TypeScript and Postgres agree on emoji), trimmed, blank = null, no control characters but tab and line breaks; ≤ 5 distinct photo ids, each a finished public upload of the reviewer. One live (not removed) review per (subject, reviewer): partial unique index `reviews_one_live_per_subject_idx`. Members of the business cannot review it or its products. `verifiedPurchase` implies an `invoiceId`. Editable only while visible, until `postedAt + 30 days` (inclusive), at most 10 edits; an edit that changes nothing is a no-op. `version` is the **content** version: it bumps on edits and status changes, never on helpful votes, so an author's edit never conflicts with voters. `postedAt` is stored at millisecond precision for exact keyset cursors. |
| `ReviewEdit` | rating, title, body, photoFileIds, replacedAt | The superseded version, appended (oldest first) by every edit. |
| `Reply` | reviewId (pk), organizationId, body, repliedBy, repliedAt, editedBy, editedAt, version | One per review; body 1-2000 characters; versioned edits; never on a removed review; `(review_id, organization_id)` references the review, so a reply can never hang off another tenant's review. |
| `HelpfulVote` | reviewId, userId, votedAt | One per (review, user); only on published reviews by someone else; `reviews.helpful_count` always equals the number of votes (trigger, under a row lock). |
| `RatingAggregate` | subjectType, subjectId, organizationId, count, averageHundredths, histogram, updatedAt | Pure `recompute(ratings)`: count = number of visible reviews, histogram sums to count, average within [1, 5] (`null` without reviews), rounded half up to two decimals with integer arithmetic exactly as Postgres `round(numeric, 2)` (fast-check properties against a bigint reference). |
| `PublicReviewView` | the public projection plus `authorName` (masked) and `viewerIsAuthor` / `viewerHasVoted` | What anonymous and other users see. `maskAuthorName` ("Priya Mehta" → "Priya M.", single names unchanged, unknown or deleted accounts → `null`) is mirrored by `app.reviews_mask_name`; the same cases are asserted in `author-name.test.ts` and the pgTAP file. |

Verified purchase (`checkPurchase`, mirrored by `app.reviews_check_invoice`): `not_found` (no such invoice at that business, or its customer record, after following merges, is not linked to the reviewer: nothing is revealed about other people's invoices), `not_issued` (draft, void, proforma, undated or future-dated), `too_old` (issued more than 90 days ago), `product_not_on_invoice`. A failing invoice refuses the post with `REVIEW_INVOICE_NOT_ELIGIBLE` and the reason, rather than silently dropping the badge.

## State machine

```mermaid
stateDiagram-v2
  [*] --> visible: PostReview
  visible --> hidden: hide (ReviewModerated hidden)
  hidden --> visible: restore (ReviewModerated approved)
  visible --> removed: remove (author deletes, or ReviewModerated removed)
  hidden --> removed: remove
  removed --> [*]
```

`moderationEvent(status, action)` maps a moderation action onto this table and answers "no change" when the review is already where the action wants it, or removed: an approval delivered late never resurrects a removed review, whose slot may already hold a new one. Removal records who removed it (`author` | `moderation`); "reviews I wrote" keeps moderation removals (with the reason) and drops the author's own deletions.

## Ports

| Port | Purpose | Adapters |
| --- | --- | --- |
| `ReviewRepository` | find by id / live by author and subject; `create` (`REVIEW_ALREADY_EXISTS`), `saveEdit(expectedVersion)`, `saveAuthorRemoval`, `saveModeration`, `reassignCustomers` | `InMemoryReviewRepository`, `SupabaseReviewRepository` (RLS reads; `reviews_post`, `reviews_edit`, `reviews_delete_own`, `reviews_apply_moderation`, `reviews_fold_merged_customers`) |
| `ReplyRepository` | find by review; `save(reply, expectedVersion \| null)` | in-memory, Supabase (`reviews_reply`) |
| `HelpfulVoteRepository` | `cast(review, voter, helpful)` → new count | in-memory, Supabase (`reviews_vote`) |
| `RatingAggregateRepository` | `get(subject)`, `list(type, ids)` | in-memory (recomputed by the store, as the trigger does), Supabase (`rating_aggregates`, public read) |
| `ReviewReadModel` | `getForViewer`, `listForSubject` (sort + cursor), `listByAuthor`, `findByAuthorAndSubject`, `listForOrganization` | in-memory, Supabase (`reviews_get_public`, `reviews_list_public`, `reviews_list_mine`, `reviews_find_mine`, `reviews_list_for_organization`) |
| `ReviewSubjectDirectory` | is the subject reviewable now, and is the reviewer a member there | in-memory, Supabase (`reviews_subject_context`) |
| `ReviewerInvoiceLookup` | the reviewer's invoice at a business (ownership via linked customer records) | in-memory, `SalesReviewerInvoiceLookup` over sales' `VerifyPurchaseQuery` (no lines there: the product rule is left to `reviews_post`) |
| `CustomerLinkLookup` | the reviewer's linked customer record at the business | in-memory, `CustomersLinkLookup` over customers' `ListMyLinkedBusinessesUseCase` |
| `ReviewPhotoVerifier` | which photo ids are not the reviewer's finished public uploads | in-memory, Supabase (`reviews_unusable_photos`) |
| `ReviewReporter` | files a report as a moderation case | `InMemoryReviewReporter` (one report per reporter and review), `PlatformAdminReviewReporter` over platform-admin's `ReportContent` |

Contract suites (`reviewRepositoryContract`, `replyRepositoryContract`, `helpfulVoteRepositoryContract`, `readSideContract`) are published at `@pravah/reviews/testing` and run against the in-memory adapters; the Supabase adapters are tested for exact calls and row mapping with `ScriptedSupabase`, plus one test over a real `createClient(...)`.

## Use cases and queries

| Use case / query | Who | Notes |
| --- | --- | --- |
| `PostReview` | signed-in user | subject must be public (active business, active product of an active business); not a member there; one live review per subject; photos checked; optional invoice → badge or `REVIEW_INVOICE_NOT_ELIGIBLE`; customer link from the invoice or the reviewer's linked record; emits `ReviewPosted` |
| `EditReview` | the author | expected version; window, edit cap and status rules; only newly added photos are checked |
| `DeleteOwnReview` | the author | idempotent |
| `ReplyToReview` | `review.reply` in the review's organization | `expectedVersion` null creates, a number edits; another tenant's review reads as missing |
| `ReportReview` | signed-in user, not the author | published reviews only; a member reporting a review of their own business from the dashboard needs `review.reply`; platform-admin applies its rate limit and one open report per reporter and subject |
| `VoteHelpful` | signed-in user, not the author | `helpful` false withdraws; idempotent |
| `ListReviewsForSubject` | anyone | sorts `recent`, `highest`, `lowest`, `most_helpful`; keyset cursor bound to its sort (`REVIEW_CURSOR_INVALID` otherwise) |
| `GetAggregate`, `GetAggregates` | anyone | empty aggregate before the first review; many subjects in the order asked |
| `ListMyReviews`, `GetMyReviewForSubject` | signed-in user | with `editableUntil`, `canEdit`, `editsRemaining`, history; "write" vs "edit your review" |
| `ListOrganizationReviews` | `review.reply` | every status, filters by status and subject, replies with versions |
| handler `reviews.applyModeration` | worker | `ReviewModerated` → hide / restore / remove; unknown review or other organization logged and skipped |
| handler `reviews.foldMergedCustomers` | worker | `CustomerMerged` → losers' reviews point at the survivor (idempotent) |

## Main flow: posting a verified review

```mermaid
sequenceDiagram
  participant C as Customer (web / app)
  participant UC as PostReviewUseCase
  participant S as reviews_subject_context
  participant SA as sales VerifyPurchaseQuery
  participant DB as reviews_post (SQL)
  participant T as reviews_refresh_aggregate (trigger)
  participant Q as outbox
  C->>UC: execute({ subjectType, subjectId, rating, ..., invoiceId })
  UC->>UC: requireActor, contract + content validation
  UC->>S: subject public? reviewer a member?
  UC->>UC: findLiveByAuthor (one per subject), photo check
  UC->>SA: invoice owned by a customer record linked to me?
  UC->>UC: checkPurchase (issued, ≤ 90 days, product line)
  UC->>DB: rpc reviews_post(...)
  DB->>DB: re-check subject, membership, uniqueness, photos, invoice + lines, customer link
  DB->>DB: insert review (visible)
  DB->>T: after insert (visible)
  T->>T: advisory lock per subject, recount, upsert rating_aggregates
  T-->>Q: RatingAggregateChanged
  DB-->>Q: ReviewPosted
  DB-->>UC: stored row (authoritative badge and customer)
  UC->>UC: read back masked name → OwnReviewDto
```

Moderation: a user's `ReportReview` → platform-admin `ReportContent` (moderation case) → an admin's `DecideModeration` → `ReviewModerated` (outbox) → `reviews.applyModeration` → `reviews_apply_moderation` (service role, row lock, idempotent) → the aggregate trigger recounts and announces. The in-memory end-to-end test (`platform-admin.integration.test.ts`) runs exactly this loop on both modules' in-memory compositions.

## Tables and RLS

| Table | Purpose | Select (`authenticated`) | Writes |
| --- | --- | --- | --- |
| `reviews` | reviews; `product_id` generated from the subject for the composite foreign key to `products (organization_id, id)`; `(customer_id, organization_id)` references `customers` | the author, members holding `review.reply`, platform admins | functions only |
| `review_replies` | one reply per review | `review.reply` members, platform admins, the author of the review answered | functions only |
| `review_votes` | pk (review_id, user_id); `(review_id, organization_id)` references the review | own votes only | functions only |
| `rating_aggregates` | pk (subject_type, subject_id): `review_count`, `average numeric(3,2)`, `histogram jsonb` | everyone, including `anon` (counts and averages only) | the trigger only |

`anon` holds no privilege on `reviews`, `review_replies` or `review_votes` (Supabase's default grants are revoked); `authenticated` only selects. Indexes: the live-review partial unique index; one partial index per public sort on `(subject_type, subject_id, <sort key>, created_at desc, id desc) where status = 'visible'`; `(user_id, created_at desc, id desc)`; `(organization_id, created_at desc, id desc)`; `customer_id`, `(organization_id, product_id)`, `invoice_id`; replies and aggregates by organization; votes by user.

Triggers: `reviews_bump_content_version` replaces the standard version bump (content and status only); `reviews_refresh_aggregate_on_insert/update/delete` fire only when the visible set or a visible rating changes, take a per-subject advisory lock so concurrent writers never store a stale count, upsert the aggregate and append `RatingAggregateChanged`; `review_votes_recount` keeps `helpful_count` equal to the votes (also when votes disappear with their user).

SQL functions (all `security definer`, `set search_path = public`, errors `CODE: detail`; each revoked from `public`, `anon` and `authenticated` and granted back to exactly its callers, checked by the pgTAP grants matrix):

- anyone (`anon`, `authenticated`, `service_role`): `reviews_list_public(type, id, sort, after_at, after_id, after_rating, after_helpful, limit ≤ 101)`, `reviews_get_public(id)`, the only anonymous path to review content, masked;
- signed-in users: `reviews_post` (→ `ReviewPosted`), `reviews_edit`, `reviews_delete_own`, `reviews_reply` (checks `review.reply`), `reviews_vote`, `reviews_subject_context`, `reviews_unusable_photos`, `reviews_list_mine`, `reviews_find_mine`, `reviews_list_for_organization` (checks `review.reply`);
- worker (`service_role`; `app.reviews_require_worker` refuses any session as a second line of defence): `reviews_apply_moderation`, `reviews_fold_merged_customers`;
- helpers in `app` (callable only by the functions above): `reviews_mask_name`, `reviews_author_name` (masked name from `user_profiles`, null for deleted accounts), `reviews_clean_text`, `reviews_photo_list`, `reviews_unusable_photo_ids` (reads `files`), `reviews_public_subject_org` (reads `organizations`, `products`), `reviews_check_invoice` (reads sales' `invoices` and `invoice_lines`, follows `customers_resolve_merged`), `reviews_public_json`, `reviews_record_json`, `reviews_iso`, `reviews_require_user`, `reviews_require_worker`.

No new permission keys: `review.reply` ("Reply to and report reviews") comes from the foundation. Column name deviation from the brief: the aggregate count is `review_count` (not `count`), to avoid a column that reads like the aggregate function in SQL and PostgREST selects.

## Events

Published: `ReviewPosted` (`reviews_post`; in memory by `PostReview`), `RatingAggregateChanged` (new, added to `catalog/reviews.ts`: the aggregate trigger; in memory by the store's `refreshAggregate`): organization, subject, count, average (two decimals, null without reviews), histogram, `changedAt`. Marketplace can keep `business_ratings` and the directory's rating from this event alone, instead of recomputing on `ReviewPosted`/`ReviewModerated` while the triggering write may not be visible yet.

Consumed (handler → event): `reviews.applyModeration` → `ReviewModerated` (published by platform-admin's `DecideModeration`; dismissed reports arrive as `approved`), `reviews.foldMergedCustomers` → `CustomerMerged`. `customers_merge` already repoints `public.reviews.customer_id` in its own transaction (reviews are keyed by reviewer and subject, never by customer, so the repoint cannot collide); the handler keeps the in-memory composition equal and is a no-op on Supabase except for a review a concurrent post attached to a loser.

## Composition

- `createInMemoryReviews({ clock, ids, publisher, invoices?, customerLinks?, reporter? })`: everything on the in-memory store; `store` seeds businesses, members, products, customers, invoices, photos and reviewer names. `createReviewsTestKit()` adds a fixed clock, sequential ids, the bus and seeding helpers.
- `createSupabaseReviews({ client, invoices, customerLinks, reporter, ids?, publisher? })`: `client` is the caller's session (`asSupabaseLike(createClient(...))`), the service role in the event worker; `invoices: new SalesReviewerInvoiceLookup(sales.queries.verifyPurchase)`, `customerLinks: new CustomersLinkLookup(customers.useCases.listMyLinkedBusinesses)`, `reporter: new PlatformAdminReviewReporter(createSupabaseReportContent(client))`. The publisher defaults to `outboxAppendedBySql`.
- `createReviewsModule(deps)`: `useCases`, `queries`, `handlers`.

## Extension points

- A new reviewable subject (a branch, a service): add it to `SUBJECT_TYPES`, the `subject_type` checks, `app.reviews_public_subject_org` and a same-organization foreign key on a generated column, as `product_id` does.
- New report reasons come from platform-admin's `REPORT_REASONS`; `REVIEW_REPORT_REASONS` is asserted equal to them.
- Ranking: a further public sort is a new `REVIEW_SORTS` entry, a comparator in `compareForSort`, a branch and a partial index in `reviews_list_public`; the cursor codec carries its key.
- Abuse controls (posting rate limits, photo moderation) fit in front of `PostReview` and `reviews_post` without changing the aggregate.

## Open items

- Review photos: the files module has no user-owned purpose for review photos yet (user files are `avatar` and `claim_upload` only). Reviews accepts any finished public upload of the reviewer (`owner_user_id` or `created_by`), so a dedicated `review_photo` purpose in files would make the upload flow explicit; nothing in reviews changes when it is added.
- Sales' public `VerifyPurchaseQuery` returns ownership, status and issue date but not the invoice's products, so through that gateway the product-line rule is decided by `reviews_post` alone (the in-memory composition checks it in TypeScript too).
- Deleting a hidden review and posting a new one gives a visible review again; moderation acts on the new one like any other.
- `docs/events.md` is generated from the catalog and needs a regeneration for `RatingAggregateChanged`.
