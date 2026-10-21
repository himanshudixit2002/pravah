# ADR-0009: Business collections default to marketplace split settlement (Razorpay Route)

Status: Accepted · Date: 2026-10-21

## Context

Customers pay businesses through the platform (invoice links, storefront orders, UPI QR). Two models exist: the platform collects and settles to the business (Razorpay Route linked accounts) or each business connects its own gateway account.

## Decision

- Default: **Route** (platform account with per-business linked accounts, automatic transfers after capture). It gives a single onboarding flow (bank details collected in the onboarding wizard), platform-level reconciliation, and lets the platform charge collection fees from the settlement.
- Businesses on the Pro plan may connect their own Razorpay account ("connected mode"); the `PaymentGateway` port exposes both through `collectionMode` on the organization's payment settings.
- Platform billing (subscriptions) always uses the platform account.
- Webhooks are the single source of truth for status; every webhook body is stored in `payment_events` before processing.

## Consequences

- KYC of linked accounts is a `later-kyc` TODO behind the `GatewayOnboarding` port; the mock adapter auto-approves.
