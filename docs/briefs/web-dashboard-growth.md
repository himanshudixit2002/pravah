# web-dashboard-growth brief

Owns `apps/web/src/app/(dashboard)/app/[orgSlug]/{campaigns,vouchers,claims,draws,gifts,loyalty,referrals,reviews}/**`, `src/features/campaigns/**`, `src/features/rewards/**`, `src/features/draws/**`, `src/features/loyalty/**`, `src/features/reviews-business/**`, message namespace `dashboard.growth`; e2e `e2e/dashboard-growth.spec.ts`. Read `_web-common.md`. Modules: rewards, engagement, reviews, customers (segments), catalog, files, reporting (campaign analytics), billing-plans (features/limits with upgrade prompts at the exact moment a limit is hit).

## Pages

- `/campaigns`: list by status with counters, templates gallery (ten templates with illustrations from tokens), `/campaigns/new` + `/campaigns/[id]/edit`: **visual drag-and-drop campaign builder** (dnd-kit): left palette of conditions and actions, canvas of rule blocks (all/any/not groups nestable), properties panel, live preview of what the customer sees (voucher card/coupon/draw entry/points), settings tabs (schedule + timezone, active days/hours, budget cost cap, issuance caps, per-customer/per-day limits, eligible branches/products/categories/segments, stacking and priority, T&C, jurisdiction, no-purchase route), validation errors from `ValidateRules`, tiered helper for spend tiers; `/campaigns/[id]`: analytics (issued/claimed/redeemed/expired, redemption rate, reward cost vs attributed revenue ROI, new vs returning, per-branch, funnel chart), status actions (activate/pause/end/archive), `/campaigns/[id]/simulate` (pick last N days → projected vouchers, cost, redemptions, charts; feature-gated).
- `/vouchers`: issued vouchers table with status, customer, campaign, expiry, revoke; bulk code generation dialog (prefix, length, count → job progress → CSV download); coupon management.
- `/claims`: review queue (risk score chips with explanations, evidence viewer with images/PDF, invoice match details, approve/reject with reason templates, bulk actions), realtime updates.
- `/draws`: list, create (campaign, tiers with prizes and counts, alternates, schedule, entropy value), commit (publish hashes), live run page (countdown, run now, animated reveal with `LiveDrawReveal` + confetti, winners list with alternates), proof publication link, winners management (verify, fulfilment tracking, deliver), winners wall settings.
- `/gifts`: prize catalog with stock, value, images, fulfilment method, claim deadline; instant-win configs (scratch/spin segments with odds and budget, preview of the game using `ScratchCard`/`SpinWheel`).
- `/loyalty`: program config (earn rate, visit points, redemption value, tiers with perks, expiry), members overview; `/referrals`: program settings, referral list with fraud flags.
- `/reviews`: business reviews with reply, report, aggregate chart.

## Tests

RTL: builder produces valid rule JSON for each template and round-trips, tier editor, odds validation (sum ≤ 100%), claim decision dialog, draw run state. Playwright: create a campaign from the "spend ₹X get Y" template, activate it (limit prompt on Starter is shown when creating a second active campaign), review a seeded claim (approve), create and run a draw with the seeded entries and see winners + verification link, configure loyalty tiers.
