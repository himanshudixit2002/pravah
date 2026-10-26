# ADR-0082: Accounting keeps its policy in its own `accounting_settings` table

Status: Accepted · Date: 2026-10-26

## Context

The brief makes manual-journal approval an organisation setting, and ADR-0012's liability model needs the value of one loyalty point, which `PointsEarned` and `PointsExpired` do not carry. The organizations module's settings sections are fixed and owned by that module.

## Decision

- `public.accounting_settings` (one row per organisation, versioned) holds `require_journal_approval` and `loyalty_point_value_minor` (0 to ₹1,000). No row means the defaults (no approval, no accrual).
- `acct_save_settings` (`organization.manage`, optimistic on the version) is the only write path; members read the row.
- The settings port combines the organisation row (name, fiscal start month, currency, zone, business type) with this policy.
- `app.acct_post` enforces the maker-checker rule itself, so it holds for every client.

## Consequences

- Engagement's loyalty program should set the same point value here when it changes its redemption rate; until then the business sets it in accounting settings.
- The organizations module needs no change; a later "accounting" section there can replace this table behind the same port.
