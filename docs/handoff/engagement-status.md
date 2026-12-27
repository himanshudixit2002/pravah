# engagement status (code, SQL and tests done; docs in progress)

**Done:** domain, contracts, application (all brief use cases, jobs, handlers incl. CustomerMerged fold and
RewardRevoked), in-memory and Supabase infrastructure, `createInMemoryEngagement` / `createSupabaseEngagement`,
contract suites + `./testing` export + entry-points test, `src/index.ts`. Catalog events added: DrawCancelled,
PrizeForfeited, PointsReversed, InstantWinVoucherWon. Migration `20261021030300_engagement.sql` (18 tables,
`public_winners` view, ~40 functions, grants by name; all table privileges revoked from anon/authenticated and
granted back narrowly; ledger identity sequence revoked) and pgTAP `supabase/tests/engagement.sql`.

**Checks now:** typecheck pass; lint pass; 107 unit tests pass (18 files); 146 TS files;
`DB_TEST_WITH=sales,rewards bash scripts/db-test.sh engagement` PASS (208 assertions).
Anon audit on a throwaway DB: only the three deliberate public paths remain (need allowlist entries:
`engagement_draw_public(uuid)`, `draw_proofs` column SELECT, `public_winners` SELECT).

**Left:** LLD `docs/modules/engagement.md`; ADRs 0110 (draw protocol), 0111 (entry pool, points lots, merge
fold), 0112 (server-decided instant win); `pnpm --filter @pravah/events typecheck lint test`; HANDOFF section 8
self-review; prettier on docs; final report. Delete this note when done.
