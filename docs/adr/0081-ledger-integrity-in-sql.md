# ADR-0081: Ledger integrity is enforced by the database, and constrained paths build their own journals

Status: Accepted · Date: 2026-10-26

## Context

The SPEC asks for "the database enforces debits = credits", immutable posted entries and locked periods. Journals reach the database from members (manual entries), the event worker (auto-posting) and jobs, through several functions with different permissions (`ledger.post`, `bank.reconcile`, `period.lock`).

## Decision

- Journals are written only by SQL functions; members have no insert or update policy on `journals` or `journal_lines`. `app.acct_post` inserts a journal as a draft, adds its lines, then flips it to posted: the JV number (`app.next_document_number`, gapless per fiscal year), the period share-lock and `journals_apply_balances` all happen at that flip.
- A deferred constraint trigger refuses an unbalanced or one-line posted journal at commit; triggers refuse any change to a posted journal or its lines (including new lines) and any posting into a locked period or closed year. Every trigger function is `security definer`, so a deferred check never runs blind under RLS.
- `(organisation, source_type, source_id)` is unique: a redelivered event returns the first journal and consumes no number. Members may post only `manual`, `recurring`, `transfer` and `opening_balance` journals, so nobody pre-empts a document's auto-posting.
- Functions whose permission is narrower than `ledger.post` build their journal lines themselves: statement categorisation and unmatch (`bank.reconcile`), bank opening balances, depreciation, and year-end closing entries (`period.lock`). The TypeScript domain builds the same lines for the in-memory adapters; the SQL result is authoritative.
- Years close in order, and the closing journal is the only posting allowed into a locked final month (named in a transaction-local setting).

## Consequences

- A bypassed client cannot unbalance, edit or back-date the books; pgTAP proves each rule, including writes around the functions.
- Reports read `account_balances` for whole periods and the lines for partial ones, so the read model must stay trigger-maintained.
