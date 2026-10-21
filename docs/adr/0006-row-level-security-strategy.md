# ADR-0006: Row Level Security on every table, helpers in the `app` schema

Status: Accepted · Date: 2026-10-21

## Context

One shared database serves every tenant and every customer. No query may rely on the client to filter by tenant.

## Decision

- Every table has RLS enabled. Tables without policies are reachable only by the service role.
- Tenant tables use `app.is_member(organization_id)` for reads and `app.has_permission(organization_id, '<perm>')` for writes; branch-scoped tables add `app.has_branch_access`.
- Customer-owned tables use `auth.uid()` ownership; business staff see them through `app.is_member` where the LLD says so.
- Public marketplace reads go through dedicated public tables or views exposing only public columns, never the tenant tables.
- Helper functions are `security definer` with a fixed `search_path`, so policies never recurse.
- Every module's pgTAP file proves that a member of organization A cannot read or write organization B's rows for each table it creates. `scripts/db-test.sh` runs them in an ephemeral database; CI runs `supabase test db` on the full stack.

## Consequences

- Defense in depth: the application layer checks permissions first, RLS checks again.
- Platform admins are a table (`platform_admins`), so admin access is auditable data, not a JWT claim.
