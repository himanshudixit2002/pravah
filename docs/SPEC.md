# Pravah: Business Platform Specification

Oct 21, 2026 · @Himanshu Dixit

You are building Pravah: small businesses run everything from one dashboard, and customers discover them, claim vouchers with invoices and win prizes. Build it phase by phase, exactly to this spec and its quality bar.

## Role and product overview

You are a principal engineer, software architect and senior product designer in one. Build like a top product company: correct first, then fast, then beautiful, and all three are mandatory.

Pravah has four surfaces:

1. **Public marketplace** (web and app): anyone can discover registered businesses, browse showcased products, see live offers and recent winners, and claim vouchers with their purchase invoices.
2. **Customer account**: one place to see every business a customer buys from, with purchases, invoices, orders and deliveries, vouchers, draw entries, winnings and loyalty points.
3. **Business dashboard**: where a small business runs everything, including company, team, products, inventory, sales, invoicing, full accounting, customers, coupon and voucher campaigns, lucky draws, gifts, announcements and reports.
4. **Platform admin console**: where the platform owner manages businesses, plans, verification, moderation and fraud.

Each business gets features according to the subscription plan it picks at registration, and can upgrade at any time.

Market: India first (INR, GST, UPI, Indian number formatting such as ₹1,00,000, English and Hindi). Every country-specific part sits behind an interface, so other taxes, currencies and languages plug in later without rewrites.

These were decided at kickoff (see ADR-0001):

- Platform name: Pravah (प्रवाह, "flow": everything flows from one dashboard)
- Brand personality and target customers: trusted, modern, warm; local shops, cafés, salons, retailers and service providers
- Business categories to launch with: retail, food and beverage, services (with sub-categories: grocery, fashion, electronics, pharmacy; café, restaurant, bakery, sweets; salon and spa, repairs, fitness, education)

## Tech stack (fixed, do not substitute)

| Layer | Choice |
| --- | --- |
| Monorepo | Turborepo + pnpm workspaces |
| Web | Next.js (App Router, React Server Components), Tailwind CSS, shadcn/ui on Radix primitives, Motion (formerly Framer Motion), TanStack Query, TanStack Table + Virtual, React Hook Form + Zod; hosted on Vercel |
| Mobile | React Native + Expo (Expo Router, EAS Build, dev client), NativeWind, Reanimated, Gesture Handler, FlashList, expo-image, expo-haptics, React Native Skia where needed; Android first, iOS-ready |
| Backend | Supabase: Postgres, Auth, Storage, Realtime, Edge Functions, pg\_cron, Queues (pgmq); search with tsvector + pg\_trgm |
| Payments | Razorpay first (UPI, cards, netbanking, payment links, subscriptions, marketplace payouts such as Route); Stripe-ready through adapters |
| Push notifications | Expo Notifications (FCM on Android) |
| Language | TypeScript everywhere, strict mode |

- Use the latest stable version of everything and verify setup steps against official docs. No deprecated APIs.
- Any library not in this table needs an ADR that justifies it.
- API keys come later. Every external service sits behind an interface with a mock adapter, so the whole product runs locally with zero real keys.

## Working method and phase roadmap

This is a large product. Build it as a sequence of phases, each one a working vertical slice. In every phase:

1. Update `docs/HLD.md` and the module LLDs, add ADRs, show me a summary, and wait for my approval.
2. Implement in this order: domain, application, infrastructure, UI.
3. Write the tests, then run typecheck, lint, test and build, and fix everything until all are green.
4. Add realistic seed data so the phase can be demoed on web and on an Android dev build.
5. Report what was built, how to try it, known limitations and the next phase, then wait.

Rules:

- Never skip a phase gate, and never build a later phase's features early. Do design interfaces so later features slot in.
- If a requirement is ambiguous, ask instead of guessing.
- No placeholder code without a `TODO(phase-N)` tag that is also listed in `docs/TODO.md`.
- Switching any service from mock to real must only need new environment variables. Validate env vars with Zod at startup, fail fast with a clear message, and keep a complete `.env.example` in each app.

### Phases

| Phase | Scope |
| --- | --- |
| 0. Foundation | Monorepo, tooling, CI, design system (tokens, typography, motion), shared kernel, web and mobile app shells, docs skeleton |
| 1. Identity, tenancy and platform services | Auth, organizations, memberships, RBAC, plans and entitlements, onboarding wizard, admin basics; payments port with Razorpay and mock adapters plus webhooks; notification service with Expo push and in-app inbox; file storage; audit log; event outbox; scheduled jobs |
| 2. Catalog and marketplace | Products, media, showcase, storefronts, public home, directory, search, follows, SEO |
| 3. Sales and customers | CRM, inventory basics, quotations, invoices, credit notes, POS, invoice PDF and QR, orders and deliveries, customer purchases hub |
| 4. Accounting and GST | Chart of accounts, double-entry ledger, auto-posting, purchases and expenses, banking and reconciliation, GST, financial statements |
| 5. Coupon and voucher engine | Campaigns, rule engine, code generation, wallet, invoice-based claims, online and in-store redemption, anti-fraud, simulation, analytics |
| 6. Rewards and engagement | Gifts and prizes, provably fair lucky draws, winners wall, scratch cards and spin wheel, loyalty points and tiers, referrals |
| 7. Growth and insight | Reviews, announcements and targeted messages, report center and analytics, accountant workspace, advanced inventory |
| 8. Launch readiness | Full admin console, security, performance and accessibility audits, load tests, runbooks, launch checklist |

### Designed now, built later

Define ports and extension points for these, but do not build them yet: bookings and appointments, staff attendance and payroll, GST e-invoicing (IRN) and e-way bills, courier integrations, WhatsApp Business messaging, OCR for receipts and invoices, Tally sync, a public API and webhooks for businesses, multi-currency, web push, an AI assistant, and the iOS release.

## Architecture

A modular monolith organized by bounded contexts, with Clean Architecture inside each module and domain events between modules.

- Dependency rule: presentation → application → domain. Infrastructure implements domain ports. The domain imports nothing from frameworks, Supabase, React or other modules.
- Modules talk only through a module's public API (its `index.ts`) or through domain events. Importing another module's internals is forbidden and blocked by ESLint boundary rules.

### Modules

identity-access, organizations, billing-plans, catalog, inventory, sales, orders-fulfillment, customers, purchasing, accounting, tax, payments, rewards (campaigns, rule engine, coupons, vouchers, claims, redemption), engagement (draws, gifts, instant-win, loyalty, referrals), marketplace, reviews, notifications, reporting, files, audit, platform-admin.

Shared kernel, kept small and stable: Money, Currency, Percentage, Quantity, branded IDs, Result, DomainError, Clock, DateRange, Pagination, and Email and Phone value objects.

### Events

- Transactional outbox: a state change and its event row are written in the same database transaction. A worker (Supabase Queues, or pg\_cron triggering an Edge Function) dispatches events to subscribers.
- Delivery is at least once, so every handler is idempotent and deduplicates by event ID.
- Typed, versioned event catalog: InvoiceIssued, InvoicePaid, InvoiceVoided, CreditNoteIssued, PaymentCaptured, PaymentRefunded, OrderStatusChanged, StockLow, CustomerLinked, CampaignActivated, CampaignEnded, RewardGranted, VoucherIssued, VoucherRedeemed, VoucherExpired, ClaimSubmitted, ClaimApproved, ClaimRejected, DrawCompleted, WinnerAnnounced, PrizeClaimed, SubscriptionChanged, ReviewPosted.
- Example: InvoiceIssued → accounting posts the journal entry; rewards evaluates campaigns and issues vouchers, draw entries or points; notifications pushes to the customer; reporting updates aggregates. None of these modules know about each other.

### Where logic runs

- Domain and application code lives in runtime-agnostic packages (no Node-only or browser-only APIs), so the same code runs in Next.js, Supabase Edge Functions (Deno) and React Native.
- Postgres also enforces critical invariants with constraints, triggers and transactional functions: balanced journals, gapless invoice numbers, atomic voucher redemption and issuance caps.
- Web uses Server Actions and Route Handlers as a thin backend-for-frontend. Mobile calls Edge Functions and RPCs. Both use the same use cases and Zod contracts.
- Scheduled work runs on pg\_cron: campaign start and end, expiries, draws, recurring invoices, report emails and points expiry.

### Multi-tenancy

- One shared database. Every tenant-owned row has `organization_id`, and Row Level Security on every table checks the caller's membership and permissions. No query relies on the client to filter by tenant.
- Automated tests prove that a member of organization A can never read or write organization B's data, for every table.
- One user can belong to many organizations (an owner with two shops, an accountant with ten clients) and switch between them.
- Customer identity is separate from business membership, so the same person can be both.

### Monorepo layout

```text
apps/
  web/                 Next.js: (public), (customer), (dashboard)/[orgSlug], (admin)
  mobile/              Expo: (public), (customer), (business)
packages/
  kernel/              shared kernel
  modules/<context>/   domain/ application/ infrastructure/ contracts/ index.ts
  events/              typed event catalog
  ui-web/              web components (shadcn-based, themed)
  ui-native/           native components (NativeWind)
  design-tokens/       colors, type, spacing, radii, shadows, motion -> Tailwind preset + native theme
  db-types/            generated Supabase types
  config/              tsconfig, ESLint with boundary rules, Prettier, test configs
  testing/             factories, fixtures, fakes, contract-test suites
supabase/
  migrations/  functions/<name>/  functions/_shared/  seed/  tests/
docs/
  HLD.md  modules/<context>.md  adr/  erd.md  events.md  runbooks/
```

Deviate from this layout only with an ADR.

## Design principles

SOLID, made concrete:

- **Single responsibility**: one reason to change per class or module. No god services, no `utils` dumping grounds.
- **Open/closed**: new payment providers, tax regimes, rule conditions, reward actions, notification channels, report types and draw methods are added by registering a new strategy or adapter, never by editing a switch statement in existing code.
- **Liskov substitution**: every adapter passes the shared contract-test suite for its port.
- **Interface segregation**: small ports such as `PaymentGateway`, `WebhookVerifier`, `PushSender`, `PushTokenRepository`, `TaxCalculator`, `CodeGenerator`, `RandomnessSource`, `FileStorage`, `SearchIndex` and `Clock`.
- **Dependency inversion**: code depends on ports; concrete implementations are wired in one composition root per app and per Edge Function.

Patterns, used where they fit and never for show: Repository, Unit of Work, Strategy, Adapter, Specification (rule conditions), Factory, explicit state machines (invoice, order, voucher, claim, draw), domain events with an outbox, and CQRS-lite read models for dashboards and reports.

Also: DRY, KISS, YAGNI, composition over inheritance, immutability by default and pure functions in the domain. Expected failures return typed `Result` values; exceptions are only for the unexpected. Every domain error maps to a consistent, friendly UI message.

## Plans and entitlements

What a business can use depends on its plan, chosen at registration and changeable at any time.

- Plans are data, not code: tables of feature flags and numeric limits per plan. Changing what a plan includes needs no deploy.
- One `EntitlementService` answers "can organization X use feature F?" and "how much of limit L is left?". The UI uses it for upgrade prompts, the application layer enforces it, and the database backs it where needed.
- Registration flow: choose a plan (with a free trial of a higher tier) → onboarding wizard → a dashboard tailored to that plan.
- Upgrades and downgrades with proration and grace periods, usage meters on the dashboard, and an upgrade prompt at the exact moment a limit is hit, never a dead end.

Default plans, loaded as seed data and editable by the platform admin:

| Feature or limit | Starter (free) | Growth | Pro |
| --- | --- | --- | --- |
| Locations / staff | 1 / 2 | 3 / 10 | Unlimited |
| Products | 50 | Unlimited | Unlimited |
| Invoices per month | 100 | 2,000 | Unlimited |
| Accounting | Income, expenses, basic reports | Full double-entry, GST reports, bank reconciliation | Adds budgets, fixed assets, multi-branch consolidation, accountant workspace |
| Coupons and rewards | Coupons, 1 active campaign | Vouchers, gifts, loyalty, 5 active campaigns | Unlimited campaigns, lucky draws, scratch cards and spin wheel, referrals, campaign simulation |
| Inventory and POS | Basic stock | Full inventory, POS | Adds batches, expiry, multi-location transfers |
| Marketplace | Basic listing | Showcase, featured collections | Priority placement, custom storefront theme |
| Extras | None | None | API and webhooks, advanced analytics, priority support |

## Identity, company and team

### Authentication and security

- Email and password, magic link, phone OTP and Google sign-in. SSR-safe sessions on web, secure token storage on mobile.
- Two-factor authentication for owners and admins, a list of active sessions and devices, and new-login alerts.

### Business onboarding

- A guided wizard with a progress checklist: business type and category, profile, logo and brand color, GSTIN and PAN (optional, verified later through an adapter), address and map pin, opening hours, payout bank details, first product, first invoice, first campaign.
- An option to load sample data, so the owner can explore before entering real data.
- Verification badge flow: documents uploaded → admin review → verified badge on the public storefront.

### Company management

- Profile: legal and display name, story, categories, gallery, social links, phone, WhatsApp, email, hours and holidays, service areas and delivery options.
- Multiple branches and locations, and multiple companies per owner, with a fast organization switcher.
- Settings: invoice number series and formats, fiscal year, tax settings, currency and locale, default payment terms, branded document templates, notification preferences, data export and account closure.

### Team, roles and permissions

- Invite staff by email or phone.
- Built-in roles: Owner, Admin, Manager, Accountant, Cashier, Inventory, Marketing and Viewer. Owners can also create custom roles from a granular permission catalog such as `invoice.create`, `ledger.post`, `campaign.publish` and `draw.run`.
- Permissions can be scoped to a branch, so a cashier sees only their own branch.
- Permissions are checked in the application layer and again in RLS.
- An audit log records every sensitive action: who, what, when, before and after values, and the IP or device. Owners can view and export it.

## Catalog, showcase and inventory

### Products and services

- Variants (size, color), SKU, barcode, HSN or SAC code, tax rate, pricing (MRP, selling, cost, wholesale tiers), units, images and video, rich description, tags, nested categories and custom attributes.
- Bulk import and export (CSV and Excel) with a validation preview, plus bulk edit.

### Showcase and storefront

- A per-product "publish to marketplace" switch, featured products, collections (for example "New arrivals" or "Festive specials") and scheduled visibility.
- Every business gets a public storefront page: hero, story, showcased products, live offers, reviews, location map, contact buttons (call, WhatsApp, directions), follow and share. Businesses pick from theme presets that stay inside the design system.
- Storefront ordering is configurable per business: enquiry only, order and pay at the store or on delivery, or pay online.

### Inventory

- Stock per location, with a movements ledger that records every change and its reason. Adjustments, transfers between branches, reorder levels and low-stock alerts.
- Optional batch and expiry tracking, and optional serial numbers.
- Valuation by FIFO or weighted average (an organization setting), which feeds cost of goods sold in accounting.

### Purchasing and expenses

- Vendors, then purchase orders → goods receipt → vendor bills → payments, plus debit notes and returns.
- Expenses with categories, receipt photo upload and recurring expenses.

## Sales and customers

### Sales documents

- Quotations → sales orders → invoices → receipts, plus credit notes, delivery challans, proforma invoices and recurring invoices.
- Invoice state machine: draft → issued → partially paid → paid or overdue → void. Voiding never deletes; it reverses.
- GST-compliant invoices: GSTIN, place of supply, HSN or SAC, CGST, SGST and IGST split, amount in words and reverse-charge flag, rendered as a branded PDF. E-invoicing (IRN) and e-way bills come later through adapters.
- Every invoice carries a signed QR code. When the customer scans it, the invoice links to their account and eligible rewards are evaluated. A payment link or UPI QR lets them pay it.
- Sharing by link, email, WhatsApp or SMS (adapters), automatic payment reminders and customer statements.
- Partial payments, advances, write-offs, payment terms and optional late fees.

### Point of sale

- On web and in the mobile business mode: fast product search, camera barcode scanning, cart, discounts, voucher redemption, split payments (cash, UPI, card), receipt share or print, and an end-of-day cash close.

### Orders and deliveries

- Order lifecycle: placed → confirmed → packed → shipped or out for delivery → delivered, plus cancelled and returned, each with timestamps and notes.
- Delivery by the business's own staff or by courier (tracking number and link; courier integrations later), with proof of delivery by photo or OTP.
- Customers see every status change in real time (Supabase Realtime) and by push notification.

### Customers (CRM)

- Profiles with contacts, addresses, GSTIN for B2B, tags, notes, purchase history, outstanding balance, lifetime value, loyalty points, rewards history and consent flags.
- Rule-based segments, for example "spent over ₹10,000 in the last 90 days".
- Import, export and duplicate merging.
- Customer linking: when a business records a customer's phone or email, the customer sees that business's invoices and orders only after verifying that phone or email with an OTP. Never expose data on an unverified match.

## Accounting and GST

Full double-entry accounting, built so a chartered accountant would trust the books.

### Ledger

- Chart of accounts with templates per business type, plus custom accounts and groups under Assets, Liabilities, Equity, Income and Expenses.
- Every business event posts a balanced journal entry automatically, through event handlers:

| Event | Journal entry |
| --- | --- |
| Invoice issued | Dr Accounts Receivable; Cr Sales, Cr GST Output |
| Payment received | Dr Bank or Cash; Cr Accounts Receivable |
| Goods sold | Dr Cost of Goods Sold; Cr Inventory |
| Vendor bill | Dr Purchases or Expense, Dr GST Input; Cr Accounts Payable |
| Voucher or discount redeemed | Dr Discount Allowed or Promotional Expense; Cr Accounts Receivable (exact treatment set in an ADR) |
| Gift or prize fulfilled | Dr Promotional Expense; Cr Inventory or Cash |
| Gateway fee charged | Dr Bank Charges; Cr Bank |

- Manual journals with an optional approval step, recurring journals and attachments.
- Integrity: the database enforces debits = credits. Posted entries are immutable, and corrections are reversal entries only. Periods can be locked, fiscal years closed and opening balances imported.

### Banking

- Bank and cash accounts, statement import (CSV and Excel), rule-based auto-categorization, matching and reconciliation, transfers and petty cash.
- Receivables and payables aging, reminders, and customer and vendor ledgers and statements.

### Reports

- Profit and Loss, Balance Sheet, Cash Flow, Trial Balance, General Ledger, Day Book, sales and purchase registers, tax summary, expenses by category and period comparisons, per branch and consolidated.
- Every number drills down to its source transactions. Export to PDF, Excel and CSV.
- Budgets versus actuals, and a fixed-asset register with depreciation schedules (straight-line and written-down value).
- Multi-currency: design the model now (exchange rates, realized and unrealized gains), build it later.
- Export to Tally and other accounting software through adapters.

### Tax engine

- A `TaxCalculator` port with `IndianGstCalculator` first: CGST plus SGST within a state, IGST across states, cess, composition scheme, exempt and nil-rated supplies, reverse charge, and TDS and TCS hooks. Line-level or invoice-level rounding is configurable.
- GST reports: GSTR-1 and GSTR-3B summaries, HSN summary, and exports in the formats needed for filing (verify the current formats).
- Another country's tax regime is a new strategy, with no changes anywhere else.

## Payments

Two money flows share one `PaymentGateway` abstraction:

1. **Platform billing**: businesses pay the platform for their plan (subscriptions, invoices, failed-payment retries and dunning).
2. **Business collections**: customers pay businesses (invoice payment links, storefront orders, UPI QR). Support both marketplace split settlements (such as Razorpay Route) and a business connecting its own gateway account, and decide the default in an ADR.

Rules:

- Orders are created server-side with idempotency keys. Secret keys never reach a client bundle.
- Checkout uses Razorpay Checkout on web and the native SDK on mobile, through an Expo config plugin and a dev client (it will not run in Expo Go).
- Webhooks are the single source of truth for payment status: verify the signature, process idempotently, and store every event in `payment_events`.
- A daily reconciliation job compares gateway records with the ledger and flags mismatches.
- Full and partial refunds reverse the related rewards and post the matching accounting entries.
- Adapters: `RazorpayGateway` (built now), `MockGateway` (local development and tests), and a `StripeGateway` stub that passes the same contract tests.

## Coupon and voucher engine

This is the platform's core differentiator. Design it with extra care and document it in its own LLD.

### Concepts

| Term | Meaning |
| --- | --- |
| Campaign | Container with a schedule, budget, audience, rules and terms |
| Rule | Conditions that, when met, trigger actions |
| Reward | What a rule grants: a coupon, voucher, draw entries, points or an instant-win play |
| Coupon | A discount code |
| Voucher | A claimable reward, optionally attached to a gift |
| Claim | A customer's request for a reward, with proof such as an invoice |
| Redemption | The use of a coupon or voucher |

### Campaign builder

- A visual, drag-and-drop builder with a live preview of what the customer will see.
- Settings: schedule and timezone, active days and hours, total budget (cost cap in ₹), issuance caps, per-customer and per-day limits, eligible branches, products, categories and customer segments, stacking and priority, and terms and conditions.
- Status workflow: draft → scheduled → active → paused → ended → archived.
- Ready-made templates: spend ₹X get Y, tiered spend rewards, festival campaigns, first-purchase welcome, Nth-visit reward, buy X get Y, birthday reward, win back inactive customers, refer a friend, and one draw entry for every ₹X spent.

### Rule engine

- Rules are data: a versioned JSON DSL validated by Zod, with composable conditions (all, any, not).
- Condition facts: invoice total, items or categories bought, quantity, payment method, branch, day and time, customer segment, visit count, lifetime spend and first purchase.
- Actions: percentage or flat discount (with a maximum cap), free item, buy X get Y, free delivery, issue a voucher (optionally with a gift), grant N draw entries (for example one per ₹500), grant loyalty points or a points multiplier, grant an instant-win play, or upgrade a loyalty tier.
- Tiered example: ₹500–1,999 earns a Bronze voucher; ₹2,000–4,999 earns a Silver voucher and 2 draw entries; ₹5,000 and above earns a Gold voucher and a gift.
- The evaluator is a pure, deterministic function: `evaluate(rules, facts, context)` returns rewards plus an explanation trace. Store the trace, so "why did I get this?" always has an answer.
- Simulation before publishing: replay the last N days of real invoices against a draft campaign and show projected vouchers, cost and expected redemptions.
- A new condition or action type is a newly registered strategy; existing code does not change.

### Codes

- Cryptographically random and unguessable, with a human-friendly alphabet (no 0, O, 1 or I), a configurable prefix and length, and uniqueness guaranteed by a database constraint.
- Bulk generation (for example 100,000 codes) runs as a background job with CSV export.
- Code types: single-use, multi-use, bound to one customer, or public. QR payloads are signed, so they cannot be forged or edited.

### Lifecycle and redemption

- Voucher state machine: generated → issued → claimed → redeemed, or expired or revoked. Every transition is audited.
- Redemption works online at checkout and in store, where the business app scans the customer's QR. An invalid code returns a clear reason.
- Redemption and cap enforcement are atomic, so nothing can be redeemed twice under concurrency. Prove it with a concurrency test.
- Clawback: when the source invoice is voided or refunded, unredeemed rewards from it are revoked automatically; campaign rules decide what happens to redeemed ones.
- Push reminders go out before vouchers expire.

### Anti-fraud

- One claim per invoice per campaign, duplicate detection by invoice fingerprint, and velocity limits per customer, device and IP.
- CAPTCHA (such as Cloudflare Turnstile, through an adapter) on public claim forms.
- A risk score that routes suspicious claims to a manual review queue, blocklists, and a full audit trail.

### Campaign analytics

- Issued, claimed, redeemed and expired counts, redemption rate, reward cost versus attributed revenue (campaign ROI), new versus returning customers, per-branch performance and funnel charts.

## Gifts, lucky draws, winners and loyalty

### Gifts and prizes

- A prize catalog with stock, value (for accounting), images, fulfillment method (pickup or delivery) and claim deadline.

### Lucky draws

- Entries come from campaign rules, for example one entry per ₹500 spent.
- Scheduled or manual draws, multiple prize tiers, alternate winners, and an eligibility re-check at draw time that removes entries from voided invoices.
- Provably fair: before the draw, publish a hash commitment of the server seed and a hash of the entry list. At draw time, combine the seed with a public entropy value announced in advance. Afterwards, publish the proof on a public verification page so anyone can check the result. Randomness comes from a `RandomnessSource` port, never `Math.random`.
- Live draw event: a countdown page, a real-time animated reveal, confetti, and push notifications to participants and winners.

### Winners

- A public winners wall per campaign, and a global winners feed on the home page. Show masked names ("Rahul S.") and masked phone numbers; photos and testimonials are opt-in.
- Winner flow: notification → identity and eligibility check → prize claim (delivery address or pickup slot) → fulfillment tracking → delivered, which posts to accounting.

### Instant-win games

- Scratch cards and spin-the-wheel. The outcome is decided server-side at issue time, within the configured odds and budget; the client only animates the reveal.

### Loyalty and referrals

- A loyalty program per business: earn rules, redemption value, tiers (Silver, Gold, Platinum) with perks, points expiry and an immutable points ledger.
- A referral program: unique links and codes, rewards for both people, and fraud checks for self-referral and device reuse.

### Compliance

- Prize promotions are regulated. Every campaign has its own terms and conditions, eligibility rules, an optional "no purchase necessary" entry route and jurisdiction settings, and draw records are kept for audit.

## Marketplace and customer account

### Home page

- A premium animated hero with one search box for businesses, products and offers.
- Sections: category browser, featured and newly joined businesses, live "spend and win" campaigns with countdowns, trending offers, a recent-winners ticker, and nearby businesses (with location permission).
- Signed-in customers also see personal sections: followed businesses, expiring vouchers and upcoming draws.

### Discovery

- A business directory with filters (category, distance, open now, has offers, verified, rating), sorting, a map view and virtualized infinite scroll.
- Typo-tolerant full-text search (Postgres tsvector + pg\_trgm) with instant suggestions and recent searches, behind a `SearchIndex` port so a dedicated search engine can replace it later.
- Public pages: business storefront, product detail, offer and campaign detail, winners, draw verification and category landing pages. All are server-rendered or statically regenerated, SEO-optimized and share-ready with dynamic Open Graph images.

### Claiming vouchers with an invoice

Customers can claim in three ways:

1. **Scan the QR** on an invoice issued through the platform: instant verification and immediate reward evaluation.
2. **Enter the business and invoice number** (plus amount and date): matched against that business's invoices.
3. **Upload an external invoice** from other billing software, as a photo or PDF with its details: it goes to the business's claims review queue for approval or rejection with a reason, or is auto-matched against sales the business imported by CSV. OCR extraction comes later through an adapter.

Customers see claim status in real time and by push notification, and a rejection always shows its reason.

### Customer account (web and app)

- **Wallet**: every coupon and voucher across businesses (active, used, expired), with a QR to redeem in store, expiry countdowns and polished card animations.
- **Purchases and deliveries**: one timeline of invoices and orders from every linked business, live order tracking and invoice downloads. This is where a customer sees which company is delivering what.
- **Draws and winnings**: entries, upcoming draws, results and prizes to claim.
- **Loyalty**: points and tier per business.
- **Following**: followed businesses and their announcements feed.
- **Everything else**: claims, reviews written, notification center, preferences, profile, and privacy controls (export my data, delete my account).

## Notifications, announcements and reviews

### Notification service

- One `NotificationService` with channels: push through Expo, an in-app inbox, and email, SMS and WhatsApp through adapters added later.
- A typed, versioned template catalog (no magic strings), per-category user preferences, quiet hours, batching into digests, and delivery tracking.
- Push details: ask permission at a meaningful moment, register and refresh the Expo push token, unregister on logout, handle foreground, background and tap, and deep-link to the exact screen. Tokens live in `push_tokens` with RLS. `ExpoPushSender` batches sends, checks receipts and removes invalid tokens.
- System notifications: order updates, claim results, voucher issued or expiring, draw reminders, winner announcements, low stock, overdue invoices, payment received and plan limits.

### Announcements and targeted messages

- Businesses post updates and offers to their followers, with media and scheduled publishing.
- Targeted messages to CRM segments, with consent checks and frequency caps.

### Reviews and ratings

- Customers review businesses and products, with photos. A review linked to an invoice gets a "verified purchase" badge.
- Business replies, reporting and moderation, and cached rating aggregates.

## Dashboard, reports, accountant workspace and admin console

### Dashboard home

- KPI cards with period comparison and animated counters: sales, collections, expenses, profit, cash and bank balance, receivables and payables.
- Sales trend, top products and customers, low stock, active campaigns and redemptions, upcoming draws, tasks and alerts, and an onboarding checklist until setup is complete.
- Widgets the owner can rearrange, saved per user.
- A command palette (Ctrl+K or ⌘K) to jump anywhere or create anything, keyboard shortcuts, and global search across the business's data.
- Dashboards read from read models and materialized views; heavy aggregates are never computed on page load.
- An `InsightsPort` ready for later AI features: natural-language questions ("what sold best last month?"), anomaly alerts and campaign suggestions.

### Report center

- Every accounting, sales, inventory, tax, customer and campaign report in one place, with saved filters, scheduled email delivery and export.

### Accountant workspace

- An accountant can be invited to many businesses with the Accountant role. A practice view lists every client with status flags: unreconciled bank accounts, unfiled GST, unlocked periods.
- Query threads on any transaction, document requests to the business, period lock and unlock, adjusting entries and bulk exports.

### Platform admin console

- Businesses: search, verification queue, plan overrides, suspend and reactivate.
- Plans and feature flags, global settings and the category taxonomy.
- Moderation of listings, reviews, campaigns and reported content.
- Fraud and risk: flagged claims, suspicious redemptions and referral abuse.
- Support "view as" impersonation, only with consent and a full audit trail.
- Platform analytics (MRR, active businesses, GMV, campaign volume), system health, job and queue monitoring, and webhook logs.

## Mobile app

One Expo app with two modes, sharing packages with the web app.

- **Customer mode**: discover and search, storefronts, wallet, scan an invoice QR to claim, purchases and delivery tracking, live draws, winners, notifications and profile.
- **Business mode**, shown when the user belongs to an organization: today's KPIs, quick invoice and POS, barcode scanning, scanning a customer's voucher QR to redeem, the claims review queue, order status updates, stock check, announcements and notifications.
- Native feel: Expo Router, gesture-driven bottom sheets, shared-element transitions, haptic feedback on key actions, skeleton loaders, pull-to-refresh, and deep links from notifications to the exact screen.
- Offline-tolerant reads from a local cache, with clear states when the network drops.
- Builds and releases through EAS: an Android dev build for development, internal testing builds, then the Play Store, with over-the-air updates for JavaScript-only changes.

## Data integrity, security and compliance

### Data rules

- Money is stored as integer minor units (paise) in `bigint` with an ISO currency code, wrapped in a `Money` value object. No floating point anywhere, and rounding rules are explicit.
- Display is locale-aware through `Intl`, including Indian digit grouping (₹1,00,000).
- Timestamps are stored in UTC (`timestamptz`) and shown in the organization's or user's timezone (default Asia/Kolkata).
- Document numbers are gapless and concurrency-safe per series and fiscal year, using row-locked counters.
- Idempotency keys on every mutation that can be retried: payments, claims, redemptions and invoice issue.
- Optimistic concurrency (version columns) on editable records.
- Master data is soft-deleted. Financial records are never deleted; they are voided or reversed.
- Audit columns (`created_by`, `updated_by`, timestamps) on every table.
- Database constraints guard the invariants: balanced journals, non-negative stock where configured, unique codes and valid state transitions.

### Security

- RLS on every table, deny by default, with a tenant-isolation test for each one.
- Permission checks in use cases and in RLS (defense in depth).
- Zod validation at every boundary: forms, server actions, Edge Functions, webhooks and imports.
- Secrets only in environment variables or Supabase Vault, never in client bundles, logs or URLs.
- Rate limiting on auth, claims, code validation and search, and CAPTCHA on public forms.
- Signed, expiring URLs for private files; uploads validated by type and size, with metadata stripped.
- Security headers and a Content Security Policy on web; secure token storage on mobile.
- An OWASP Top 10 review before launch, and dependency audits in CI.

### Privacy and compliance

- Full organization data export, account deletion workflows, consent tracking and retention policies.
- Designed to comply with India's Digital Personal Data Protection Act (verify the current rules).
- Backups with point-in-time recovery, and a tested restore runbook.

## Premium design and motion

The product must look and feel as polished as the best SaaS products in the world: calm, confident, fast and delightful, with no generic template look. This matters as much as the code.

### Design system first (Phase 0)

- Tokens: semantic colors for light and dark themes, a refined type scale with a high-quality variable font pairing, 4/8px spacing, radii, elevation and shadows, blur and gradients.
- Motion tokens shared by web and mobile: durations (fast 150ms, base 250ms, slow 400ms), easing curves and spring presets.
- Components with every state (hover, focus, active, disabled, loading, error, empty): buttons, inputs, selects, date pickers, data tables, cards, modals, sheets, toasts, tabs, command palette, skeletons and charts.
- A component playground page that shows every component in every state.
- Light and dark mode, both first-class.

### Motion language

- Smooth route transitions, shared-layout animations from list to detail, scroll-reveal sections, a layered gradient or parallax hero, hover lift on cards, animated number counters, animated charts and staggered list entrances.
- Optimistic UI so actions feel instant, and skeleton shimmer instead of spinners.
- Signature moments: the live draw reveal, winner confetti, voucher card flip and shine, scratch cards (canvas on web, Skia on mobile), a spin wheel with natural easing, and drag-and-drop in the campaign builder.
- Mobile: Reanimated animations on the UI thread, gesture-driven interactions and haptics.

### Animation rules

- Animate only `transform` and `opacity`, hold 60 fps, and never block input.
- Lazy-load heavy animation code (for example Motion's `LazyMotion`).
- Every animation respects `prefers-reduced-motion` with a graceful fallback.
- Motion carries meaning (feedback, hierarchy, continuity); decoration that slows people down is cut.

### Visual quality bar

- A consistent spacing rhythm on aligned grids, one icon set, crisp typography, and high-quality images with blur placeholders.
- Thoughtful empty states, error pages and loading states on every screen.
- Before each phase gate, review every new screen at phone, tablet and desktop widths in both themes, and fix anything that looks unfinished.

## Performance, SEO, accessibility and localization

### Performance budgets

Enforce these in CI wherever possible:

| Target | Budget |
| --- | --- |
| Lighthouse on public pages (mobile) | 95+ in Performance, Accessibility, Best Practices and SEO |
| Largest Contentful Paint | Under 2.5 s |
| Interaction to Next Paint | Under 200 ms |
| Cumulative Layout Shift | Under 0.1 |
| JavaScript per route | A budget set in Phase 0 and checked by bundle analysis |
| Animations | 60 fps on a mid-range Android phone |

- Server Components by default; client components only where interaction needs them.
- Streaming with Suspense, route prefetching, caching and incremental regeneration with tag-based revalidation when a business updates its data, and edge caching for public pages.
- Optimized images everywhere (`next/image`, Supabase image transformations, AVIF and WebP).
- No request waterfalls: fetch in parallel, and paginate or virtualize any list that can grow.
- Database: an index for every query path (verified with `EXPLAIN`), no N+1 queries, and read models for analytics.
- Mobile: Hermes, FlashList, image caching, memoization where profiling shows a benefit, and a startup-time budget.

### SEO

- Server-rendered or statically regenerated public pages with semantic HTML, metadata and canonical URLs.
- JSON-LD structured data: LocalBusiness, Product, Offer, Review and BreadcrumbList.
- A dynamic sitemap and robots.txt, dynamic Open Graph images and clean slugs.

### Accessibility

- WCAG 2.2 AA: keyboard navigation, focus management, accessible Radix primitives, sufficient contrast, screen-reader labels and reduced-motion support.
- On mobile: accessibility labels, large touch targets and support for system font scaling.

### Localization

- No hard-coded strings from day one. English and Hindi first, ready for more Indian languages.
- Locale-aware numbers, dates and currency.

## Code quality, testing and CI/CD

### Code quality standards

- TypeScript `strict`, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No `any`, no `@ts-ignore`, and no non-null assertions without a comment explaining why.
- ESLint with layer and module boundary rules, plus Prettier. Zero warnings allowed.
- Small files and functions, descriptive names, and constants or enums instead of magic numbers and strings.
- Comments explain why, not what. Public APIs have TSDoc.
- Error boundaries in the UI, and errors are never swallowed.
- No dead code and no commented-out code. Each change leaves the codebase cleaner than it found it.

### Testing

| Layer | What and how |
| --- | --- |
| Unit | Domain and use cases with Vitest; near-100% coverage for money, tax, ledger, rule engine, code generation and state machines |
| Property-based | fast-check for money and tax rounding, ledger balance, rule-engine determinism and code uniqueness |
| Contract | Every adapter against its port's shared suite: payment gateways, push senders, tax calculators, storage, search, randomness |
| Database | RLS tenant isolation for every table, constraint and trigger tests, and concurrency tests for redemption caps and document numbering |
| Integration | Edge Functions and webhooks against local Supabase |
| Component | React Testing Library and React Native Testing Library |
| End-to-end | Playwright on web, Maestro on mobile |
| Visual regression | Key pages and components in both themes |

Key end-to-end journeys:

1. A business signs up, adds a product and issues an invoice; the customer scans the QR, receives a voucher and redeems it in store; the ledger shows the correct entries.
2. A lucky draw runs from entries to a verified, announced winner.
3. An external invoice claim goes through review to approval or rejection.

### Observability

- Structured logging behind a `Logger` port, error tracking (Sentry adapter) on web, mobile and Edge Functions, product analytics behind an `AnalyticsPort`, and correlation IDs from web through functions to database events.

### Developer experience and CI/CD

- Husky, lint-staged and commitlint with Conventional Commits.
- GitHub Actions: typecheck, lint, unit, integration (local Supabase), end-to-end, build, bundle-size check and Lighthouse CI, with Turborepo remote caching.
- Vercel preview deployments for every pull request, EAS builds for Android, and database migrations applied through CI after review.
- Separate local, staging and production environments, each with its own Supabase project.
- Seed scripts that create a rich demo: several businesses across categories, products, invoices, campaigns and a completed draw with winners.

## Documentation, definition of done and where to start

### Documentation deliverables

- `docs/HLD.md`: system context, containers, module map, event flows, deployment topology, security model and scaling strategy, with Mermaid diagrams.
- `docs/modules/<module>.md`, one LLD per module: responsibilities, entities and invariants, ports, use cases, state machines, sequence diagrams, tables and RLS policies, and events published and consumed.
- `docs/erd.md`, `docs/events.md`, `docs/adr/` (one record per decision: context, decision, alternatives, consequences) and `docs/runbooks/` (deploys, migrations, incidents, restore).
- A README that gets a new developer running in under 10 minutes.
- "How to extend" guides: adding a payment provider, tax regime, rule condition or action, notification channel and report.

### Definition of done

Each phase is done when:

- [ ] Its design docs were approved by me before implementation
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build` all pass
- [ ] The seed demo works on web and on an Android dev build
- [ ] Performance and accessibility budgets are met for the phase's pages
- [ ] Docs are updated and every TODO is tracked

The whole product is done when:

- Every flow runs end-to-end with mock adapters, and switches to real providers by adding environment variables only.
- Adding a payment provider, tax regime, rule type or notification channel needs no change to existing domain or use-case code.
- A new developer can understand the system from the docs alone.

### Where to start

Start with Phase 0. First show me the HLD summary, the module map and the phase plan, then wait for my approval before writing any code.
