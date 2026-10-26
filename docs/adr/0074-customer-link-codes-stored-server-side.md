# ADR-0074: Customer link codes are stored and QR links resolved server-side only

Status: Accepted · Date: 2026-10-26 · Area: customers (used by the web and mobile apps, rewards claims)

## Context

Customer linking (SPEC "Customer linking") must never expose a business's records on an unverified
match: a platform user sees a business's documents only after proving the phone or email that business
recorded. The use case mints a six-digit code, sends it to the recorded contact and stores only
`sha256(verificationId ':' code)`; `customers_confirm_link` compares the hash and links every live row
with that contact across organizations.

The first version let the signed-in user call the SQL functions behind those steps directly:

- `customers_start_link` (granted to `authenticated`) took the hash from the caller. Whoever chooses the
  hash knows the code, so any user could "verify" someone else's phone and be linked to every business's
  record of it, with that customer's invoices and orders behind it.
- `customers_link_by_qr` (granted to `authenticated`) returned the recorded phone or email of any
  customer id in its `verification_required` answer, without the QR signature ever being checked.
- `customers_contact_exists` answered "is this contact on the platform" with no rate limit, while the
  start it preceded was limited to three per user per hour.
- The caller also chose the code's lifetime and attempt budget.

## Decision

1. **Server-only writes.** `customers_start_link(p_user_id, ...)` and `customers_link_by_qr(p_user_id,
   ...)` are granted to `service_role` only and refuse any caller with a session
   (`app.customers_require_worker`, the second line of defence for the day a default privilege leaks
   EXECUTE). The application server calls them with the user id it authenticated.
   `customers_confirm_link` and `customers_my_linked_businesses` stay with the signed-in user
   (`auth.uid()`): confirming needs the code, which only the contact's owner received.
2. **Two clients in the Supabase composition.** `createSupabaseCustomers({ client, serviceClient, ... })`
   takes the caller's client for everything RLS guards and a service-role client used by
   `SupabaseLinkVerificationRepository` for exactly those two writes. The service-role client lives in
   the server composition root only (web server, Edge Functions); workers pass the same client twice.
3. **The existence check is part of the rate-limited start.** `customers_contact_exists` is removed. The
   start reports `matched`; a start for a contact no business recorded is still stored, already
   exhausted (attempts = max), so it counts toward the three starts per hour and can never be confirmed.
   The port method `LinkVerificationRepository.contactExists` is removed; `start` returns `LINK_NO_MATCH`.
4. **Platform caps win.** The store caps the code's lifetime at `OTP_TTL_SECONDS` (10 minutes) and the
   attempts at `MAX_OTP_ATTEMPTS` (5) whatever the configuration or the caller asked
   (`capVerification` in TypeScript, the same arithmetic in SQL, a check constraint on `max_attempts`).

## Alternatives

- Generating the code inside Postgres and returning it to the server: keeps the hash server-side too, but
  the code would travel back through PostgREST responses and logs, and the in-memory adapter could no
  longer share the use case's code path.
- Keeping `customers_contact_exists` with its own rate limit: a second counter for the same question;
  folding it into the start bounds probes with the limit users already have.
- Phone verification through Supabase Auth OTP: an alternative start path once identity-access exposes
  it; it would not remove the need to keep the QR lookup server-side.

## Consequences

- Composition roots that build the customers module over Supabase must pass `serviceClient`; a session
  client in its place fails closed with `FORBIDDEN`.
- `LinkByInvoiceQr` must be called by server code after the sales module verified the QR signature; the
  recorded contact it learns never reaches the scanner, only the masked form in the verification view.
- A wrong number still spends one of the three hourly starts; that is the price of not answering "is
  this phone on the platform" for free.
- pgTAP proves the grants (a matrix over every function), the in-function refusal, the caps and the
  probe accounting; the contract suites run the same rules against the in-memory adapter.
