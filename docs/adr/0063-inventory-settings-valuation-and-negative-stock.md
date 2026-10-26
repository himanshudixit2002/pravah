# ADR-0063: Inventory settings, valuation and the negative-stock policy

Status: Accepted · Date: 2026-10-26

## Context

The SPEC asks for valuation "by FIFO or weighted average (an organization setting)" and for
"non-negative stock where configured". `organization_settings` (organizations module) holds a fixed
set of sections validated by `app.org_check_settings` and `org_update_settings`; it has no inventory
section, and another module may not add one. Sales calls `inventory_issue` inside
`sales_issue_invoice`, so the policy must be enforced in SQL, not only in TypeScript. The catalog
tracks stock for every new variant by default (`track_inventory` defaults to true).

## Decision

- Inventory owns `public.inventory_settings` (one row per organization): `valuation_method`
  (`weighted_average` | `fifo`), `allow_negative_stock`, `expiry_alert_days`, `version`. No row means
  the defaults; `inventory_get_settings` and `inventory_update_settings` (permission
  `organization.manage`, optimistic `version`, 0 before the first save) are the only access paths.
- Defaults: weighted average, negative stock **allowed**, 30 days. A new shop must be able to bill
  before it has counted its opening stock; businesses that want strictness switch it off.
- Callers can only tighten the policy: `p_allow_negative = false` refuses negative stock even where
  the organization allows it (marketplace orders, prizes); `null`/`true` defer to the setting. A
  `stock_levels` trigger refuses any decrease below zero while the organization disallows negatives,
  so the rule holds even for writes that bypass the functions.
- Cost flow is independent of physical picking: FEFO decides which batch leaves, FIFO or the
  weighted-average pool decides what it costs. Every split hands the remainder to the last part
  (`app.inventory_share` = `shareOf`), so issued cost never exceeds received cost and a full sell-out
  costs exactly what was received (fast-check properties in `domain/valuation.test.ts`).
- Units issued beyond positive stock are costed at a fallback (current average, else the last
  receipt cost, else the catalog cost price, else zero). A later receipt first refills the negative
  part; those units carry no value forward, so value never goes negative and FIFO layers always hold
  exactly the positive stock. The difference between the estimate and the real cost is not re-posted.
- Switching the method re-expresses every position of the organization in the same transaction: to
  FIFO one layer per position at its current value, to weighted average the layers go.

## Alternatives

- A new section in `organization_settings`: needs changes to another module's table, validation
  function and TypeScript contracts; rejected.
- Negative stock disallowed by default: safer data, but every first invoice of a new shop would fail
  until opening stock is entered, because variants track stock by default; rejected.
- Letting callers loosen the policy (`p_allow_negative = true` wins): any cashier could oversell an
  organization that forbids it; rejected.

## Consequences

- Sales, orders and engagement pass `null` unless they need stricter behaviour.
- Reports show the method in force; a method switch is a valuation event the owner triggers
  knowingly (the settings screen must say so).
