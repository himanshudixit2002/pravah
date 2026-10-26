# ADR-0075: A customer merge repoints references; owners fold per-customer aggregates on CustomerMerged

Status: Accepted · Date: 2026-10-26 · Area: customers (affects sales, orders-fulfillment, rewards, engagement, reviews, payments, marketplace)

## Context

`MergeCustomers` retires duplicate customer rows into a survivor. Other modules store `customer_id` in
their own tables, created by later migrations. The customers module cannot know their constraints, yet
after a merge the survivor must carry the losers' history: invoices, orders, vouchers, claims, entries.

`customers_merge` repoints `customer_id` in a fixed list of tables guarded by `to_regclass`, so migration
order does not matter. Two kinds of table break a blind `update ... set customer_id = survivor`:

- tables keyed by customer, one row per (organization, customer): loyalty accounts, per-campaign customer
  counters. When survivor and loser both have a row, the update violates the key and the whole merge
  fails with a unique violation;
- immutable tables (ledgers guarded by triggers), which refuse the update.

The merge also used to apply a plan computed from rows read earlier, so an edit landing in between was
overwritten.

## Decision

1. **The repoint list holds plain references only.** A module that adds a table with a plain
   `customer_id` reference adds it to the list in `customers_merge` (still `to_regclass`-guarded). Tables
   keyed by customer and immutable tables are never listed.
2. **Owners fold aggregates.** A module with per-customer aggregate or immutable rows consumes
   `CustomerMerged { organizationId, survivorCustomerId, mergedCustomerIds }` and folds the losers' rows
   into the survivor's (for example: sum loyalty balances and recompute the tier, append transfer entries
   to a ledger). Each loser id appears once in the event.
3. **Merges are optimistic.** `MergePlan.expectedVersions` records the version of every row the plan was
   computed from; `customers_merge(..., p_expected_versions)` locks all rows in id order and raises
   `CONFLICT` when any version moved, so the user replans instead of losing a colleague's edit.

## Alternatives

- Catching unique violations per table and skipping: silently leaves history on a retired row.
- A registry table where modules declare how to merge their rows: more machinery than one list plus an
  event that already exists.
- Leaving loyalty accounts in the list: blocks every merge where both customers hold points.

## Consequences

- engagement (loyalty accounts, points ledger, per-customer counters) and rewards
  (`campaign_customer_counters`) handle `CustomerMerged` when they are built; their LLDs say how.
- Facts that arrive later for a loser still land on the survivor: `app.customers_resolve_merged` follows
  `merged_into_id`, which a composite foreign key keeps inside the organization.
- `customers_merge` gained the optional `p_expected_versions jsonb` parameter (last); the TypeScript
  adapters always pass it.
