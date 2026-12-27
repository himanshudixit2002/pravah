# Web customer account (item 21) status

Work in progress; nothing committed. Owned: `apps/web/src/app/(customer)/account/**` (not `layout.tsx`), `apps/web/src/features/customer/**`, the `customer` namespace of `apps/web/messages/*.json`, `apps/web/e2e/customer.spec.ts`.

## Approach
- Data seam: `src/features/customer/shared/loadable.ts` (`Loadable<T>`: ready, or unavailable because a module is not in the composition root). Pages render `UnavailableSection` for unwired modules; no fake data.
- Messages: source of truth `customer.<locale>.json` is applied with a script that replaces only the `customer` block of each catalog (other namespaces verified unchanged).

## Done
- Shared: loadable, paths, account date formatting (profile time zone), form error keys, live refresh (Realtime), unavailable states, skeletons, action helpers.
- Settings (`/account/settings?tab=`): profile (name, avatar upload, marketing consent), preferences (language with cookie switch, time zone, theme, reduced motion), password, two-step verification (auth feature's `TotpEnrollment`, factor removal), devices (revoke one / others), linked businesses (verified contacts, OTP link flow), privacy (data export with signed download, account deletion schedule/cancel).
- Early typecheck: no errors in customer files.

## Left
Notifications (inbox + preferences), overview, wallet, claims, purchases/orders/invoice PDF, draws, loyalty, following, reviews, tests, e2e spec, full web checks.
