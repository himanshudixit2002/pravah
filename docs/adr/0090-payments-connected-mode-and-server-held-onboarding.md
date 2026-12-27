# ADR-0090: Connected collection mode is gated on `api_access`; onboarding results are server-held

Status: Accepted · Date: 2026-10-26 · Area: payments (affects billing-plans' plan data, the web/mobile settings screens)

## Context

ADR-0009 makes Razorpay Route the default collection mode and lets Pro businesses connect their own gateway account ("connected mode"). Two questions were open:

1. The kernel's `FEATURE_KEYS` has no `payments.connected` key, and kernel changes belong to a separate item. Payments must still refuse connected mode outside Pro.
2. `gateway_accounts.status` decides whether an organization may collect at all. A billing manager calling a member-facing SQL function could otherwise mark a Route account `active` without onboarding, or point `credentials_ref` anywhere.

## Decision

- `SetupCollections` in connected mode requires the Pro-only feature `api_access` (`CONNECTED_COLLECTIONS_FEATURE`) through `ensureFeature`. When the kernel gains a dedicated key, only that constant changes.
- Onboarding results (mode, status, linked account id, vault reference, masked bank details) are written only by the service role (`payments_save_gateway_account`), after the use case checked `billing.manage`; the Supabase adapter routes `GatewayAccountRepository.save` through the service client. Billing managers change only the UPI profile themselves (`payments_update_collection_profile`). Connected keys are stored in Supabase Vault by service-role functions; the table keeps the secret's name only.

## Alternatives

- Add `payments.connected` to the kernel now: touches a shared package outside this item.
- Check the plan code (`pro`): plans are data the platform admin can rename or reshape.
- Let members write the whole account under RLS: a client could enable collections without onboarding.

## Consequences

- Plans that should offer connected collections must include `api_access` until a dedicated key exists.
- The web and mobile composition roots must pass the service client to `createSupabasePayments` (they already hold one for customers' server-held writes, ADR-0074).
