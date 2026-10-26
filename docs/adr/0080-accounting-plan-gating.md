# ADR-0080: The ledger is never plan-gated; the tooling on top of it is

Status: Accepted · Date: 2026-10-26

## Context

The plans sell "income, expenses, basic reports" (Starter), "full double-entry, GST reports, bank reconciliation" (Growth) and "budgets, fixed assets, consolidation" (Pro). If postings depended on the plan, a business upgrading from Starter would find months of invoices, payments and bills missing from its books and would need a backfill that replays events.

## Decision

- Every event handler posts on every plan, and the chart is initialised on every plan. The trial balance, P&L, balance sheet, cash flow, general ledger, day book, aging and party statements are on every plan.
- `accounting.full` gates the tooling: manual and recurring journals, approval, reversal, periods and year-end close, opening balances, transfers, statement import, categorisation and reconciliation, sales and purchase registers, the tax summary and the Tally export.
- `accounting.advanced` gates budgets, budget versus actual and the fixed-asset register.
- Creating accounts and bank accounts stays on every plan: receipts and expenses need somewhere to land.

## Consequences

- An upgrade needs no data migration; a downgrade hides tools, never data.
- `RunRecurringJournals` skips organisations that lost `accounting.full` instead of failing the sweep.
