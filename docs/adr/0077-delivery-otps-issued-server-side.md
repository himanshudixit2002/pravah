# ADR-0077: Delivery OTPs are issued server-side and never readable

Status: Accepted · Date: 2026-10-26 · Area: orders-fulfillment (affects notifications, web and mobile composition roots)

## Context

Proof of delivery by OTP only proves something if the delivery person cannot produce the code
without the customer. A delivery person is a member with `order.manage`. If the code were generated
or stored through their own session (an RPC they may call, or a column they may read), they could set
a code of their choice, or brute-force a six-digit hash offline, and "verify" a delivery that never
happened. Customers module faced the same problem with link codes (ADR-0074).

## Decision

- The application server generates the code (`RandomnessSource`, six digits, uniform), hashes
  `order-delivery:<order id>:<code>` with SHA-256, and stores only the hash through
  `orders_issue_delivery_otp`, which is executable by `service_role` only and checks that no end-user
  JWT is present. The Supabase repository takes a separate `serviceClient` for this one call.
- `order_fulfilments.proof_otp_hash` is excluded from the column grants: no API role can select it;
  the JSON every read returns never includes it, only `expiresAt`, `attempts`, `maxAttempts`.
- The code goes to the customer through `DeliveryOtpSender` (notifications channels; a mock records
  it locally). It is sent on own-staff dispatch when `order_settings.delivery_otp` is on, and can be
  resent (new code, attempts reset).
- Verification (`orders_capture_proof`, members) compares hashes; a wrong code increments
  `otp_attempts` and returns `{verdict: invalid}` instead of raising, so the count commits. Five wrong
  tries lock the code; it expires after `otp_ttl_minutes`.

## Alternatives

- SQL generates the code and returns it: the caller (a member) would see it.
- Peppered hash readable by members: still brute-forceable with the pepper leaked to any server log.

## Consequences

- Web server actions and the mobile Edge Function that start deliveries need the service-role client
  next to the member's client, like the customer-linking flows.
- Photo proof needs no secret: any member with `order.manage` captures it with a file id.
