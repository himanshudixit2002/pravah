# ADR-0050: `user_profiles` mirrors the auth contact columns; linking requires a verified contact

Status: Accepted · Date: 2026-10-21

## Context

Several modules need a user's email or phone and whether it is verified: customers links a platform user to a business's customer records, notifications picks delivery channels, platform-admin searches users. `auth.users` holds that data but is not part of the PostgREST surface, carries secrets next to it, and is owned by GoTrue.

## Decision

- `public.user_profiles` carries `email`, `phone`, `email_verified_at` and `phone_verified_at`, written only by the `auth.users` triggers (`handle_new_user`, `handle_user_updated`) and `identity_register_user`. A column-guard trigger rejects client writes to these columns (`FORBIDDEN`, `42501`).
- Other modules read contact data from `user_profiles` (under RLS: own row, or platform admin) and never from `auth.users`.
- `requireVerifiedContact(profile)` is the only rule that decides which contact a module may match on: a profile with no verified contact cannot be linked to anything.

## Alternatives

- Reading `auth.users` through security definer functions per module: duplicates the access rule in every module and couples them to GoTrue's schema.
- Storing only the verification timestamps and asking the auth API for the values: one round trip per lookup and no SQL joins.

## Consequences

- One row per user with everything a module needs; `user_profiles_email_idx` / `_phone_idx` make contact matching cheap.
- Account deletion anonymises these columns, so stale matches cannot happen after the grace period.
- Changing an email in GoTrue is reflected on the next trigger run; the profile version bumps, which may surface as a `CONFLICT` to a concurrent profile edit (retry).
