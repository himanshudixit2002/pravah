# reviews status (wave 3, `@pravah/reviews`)

**Done (all files consistent; nothing committed):**
- Domain, application (6 use cases, 6 queries, handlers `ReviewModerated` + `CustomerMerged`), contracts, in-memory + Supabase adapters, gateways (customers `CustomersLinkLookup`, platform-admin `PlatformAdminReviewReporter` on its real `ReportContent`, sales `SalesReviewerInvoiceLookup` typed structurally on sales' `VerifyPurchaseQuery`), factories, test kit, `./testing` entry (contract suites) + `entry-points.test.ts`, public `index.ts`.
- Event `RatingAggregateChanged` added to `packages/events/src/catalog/reviews.ts` (events typecheck/lint/test pass).
- Migration `supabase/migrations/20261021030400_reviews.sql` (tables, RLS, triggers, 14 functions, grants by name, anon only through masked functions + `rating_aggregates`).
- pgTAP `supabase/tests/reviews.sql` (plan 182) incl. grant matrix and cascade deletes; LLD `docs/modules/reviews.md`.

**Checks now:** `pnpm --filter @pravah/reviews typecheck` pass, `lint` pass, `test` pass (217 tests, 96 TS files);
`DB_TEST_WITH=sales bash scripts/db-test.sh reviews` PASS (182; inventory and platform-admin committed; sales has no migration yet, so nothing of sales was applied).

**Left:**
1. When `supabase/migrations/20261021020200_sales.sql` exists: check the columns `app.reviews_check_invoice` reads (`invoices.status, is_proforma, issued_at, customer_id, organization_id`; `invoice_lines.invoice_id, product_id`), consider a composite FK `(invoice_id, organization_id)` if sales has `unique (id, organization_id)`, and add a pgTAP "verified badge" section (own recent invoice → badge + customer; other user's → not_found; draft/void → not_issued; >90 days → too_old; product not on lines → product_not_on_invoice; other org → not_found). Update `select plan(n)` exactly.
2. When `@pravah/sales` exports `VerifyPurchaseQuery`: type `VerifyPurchaseSource` as `Pick<VerifyPurchaseQuery, 'execute'>` (keep tests green).
3. Run `DB_TEST_WITH=sales bash scripts/db-test.sh reviews` (plain once sales is committed), then `pnpm prettier --write packages/modules/reviews docs/modules/reviews.md packages/events/src/catalog/reviews.ts docs/handoff/reviews-status.md` (Prettier has no SQL parser here), HANDOFF §8 self-review, final report.

**Notes for the report:** files has no user-owned `review_photo` purpose (reviews accepts the reviewer's own finished public uploads); `docs/events.md` needs regenerating; aggregate column is `review_count` (brief said `count`); ADR 0120 is taken by files, so no ADR.
