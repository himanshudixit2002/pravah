# web-customer brief

Owns `apps/web/src/app/(customer)/account/**` (pages; the layout is the shell's), `src/features/customer/**`, message namespace `customer`; e2e `e2e/customer.spec.ts`. Read `_web-common.md`. Modules: rewards (wallet, claims), sales (invoices), orders-fulfillment, engagement (draws, loyalty, winners), marketplace (following, feed), reviews, notifications, identity-access (profile, preferences, privacy, sessions, 2FA), customers (link verification, linked businesses).

## Pages

- `/account` overview: greeting, quick stats (active vouchers, points across businesses, upcoming draws), recent activity.
- `/account/wallet`: every coupon/voucher across businesses (tabs active/used/expired), `VoucherCard` grid with flip (back shows QR for in-store redemption + code + T&C), expiry countdowns, filters by business; `/account/wallet/[voucherId]` detail with large QR, "why did I get this?" explanation (`ExplainReward`).
- `/account/purchases`: one timeline of invoices and orders from every linked business (which company is delivering what), invoice download (PDF route), pay-now for unpaid invoices (payment link / mock checkout), `/account/purchases/invoices/[id]`, `/account/orders/[id]` live tracking (Realtime), proof of delivery, return request.
- `/account/draws`: entries, upcoming draws with countdowns, results, prizes to claim (claim form with address/pickup slot), winner status timeline.
- `/account/loyalty`: points and tier per business with progress to next tier, history ledger.
- `/account/following`: followed businesses + announcements feed.
- `/account/claims` + `/account/claims/[id]`: status realtime, rejection reasons, evidence.
- `/account/reviews`: reviews written, edit within window.
- `/account/notifications`: inbox, mark read, preferences per category, quiet hours.
- `/account/settings`: profile (name, avatar upload, locale, timezone, theme), security (password change via Supabase, 2FA enrol with QR using the auth feature's component, active sessions and devices with revoke), linked businesses (verified contacts, start verification with OTP), privacy (export my data → job + download, delete my account with grace period and cancel).

## Tests

RTL: wallet filtering, voucher flip accessibility, claim status badge mapping, settings forms. Playwright: seeded customer signs in (phone OTP), sees wallet with vouchers, opens one and sees QR, views purchases timeline with an invoice and an order, downloads the invoice PDF (response content-type), toggles a notification preference.
