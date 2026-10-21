# Pravah: High-Level Design

Small businesses run everything from one dashboard; customers discover them, claim vouchers with invoices and win prizes. India first; every country-specific part sits behind an interface.

## 1. System context

```mermaid
C4Context
  title System context
  Person(owner, "Business owner / staff", "Runs the business from web and the mobile business mode")
  Person(customer, "Customer", "Discovers businesses, claims vouchers, tracks orders and draws")
  Person(admin, "Platform admin", "Manages businesses, plans, verification, moderation and fraud")
  System(pravah, "Pravah", "Marketplace, customer account, business dashboard, admin console")
  System_Ext(razorpay, "Razorpay", "Payments, subscriptions, Route settlements, webhooks")
  System_Ext(expo, "Expo Push / FCM", "Push notifications")
  System_Ext(sms, "SMS / Email / WhatsApp providers", "Messaging (adapters, mock locally)")
  System_Ext(turnstile, "Cloudflare Turnstile", "CAPTCHA on public claim forms")
  Rel(owner, pravah, "Uses")
  Rel(customer, pravah, "Uses")
  Rel(admin, pravah, "Uses")
  Rel(pravah, razorpay, "Creates orders, receives webhooks")
  Rel(pravah, expo, "Sends push")
  Rel(pravah, sms, "Sends OTPs, reminders")
  Rel(pravah, turnstile, "Verifies tokens")
```

## 2. Containers

```mermaid
flowchart LR
  subgraph Clients
    Web["Next.js 16 web app<br/>(public, customer, dashboard, admin)<br/>Vercel"]
    Mobile["Expo app<br/>(customer mode, business mode)<br/>EAS / Play Store"]
  end
  subgraph Supabase
    Auth["Auth (email, magic link, phone OTP, Google, TOTP MFA)"]
    PG[("Postgres 17<br/>RLS on every table<br/>pgmq queue · pg_cron · tsvector/pg_trgm")]
    Storage["Storage (signed URLs, image transforms)"]
    Realtime["Realtime (order status, claims, draws)"]
    Edge["Edge Functions (Deno)<br/>event-worker · razorpay-webhook · draw-runner · scheduled jobs"]
  end
  Web -- "Server Actions / Route Handlers → use cases → supabase-js (RLS) + RPC" --> PG
  Web --> Auth
  Mobile -- "supabase-js (RLS) + RPC + Edge Functions" --> PG
  Mobile --> Auth
  Mobile --> Realtime
  Web --> Realtime
  PG -- "pg_cron + pg_net" --> Edge
  Edge --> PG
  Edge --> Storage
  Razorpay["Razorpay"] -- webhooks --> Edge
  Edge -- "Expo push" --> ExpoPush["Expo Notifications"]
```

Both apps and every Edge Function share the same TypeScript packages. The composition root per app wires adapters: Supabase repositories and real gateways, or in-memory repositories and mock gateways.

## 3. Module map

A modular monolith organised by bounded contexts (`packages/modules/<context>`), Clean Architecture inside each, domain events between them (ADR-0003, ADR-0004).

| Area | Modules |
| --- | --- |
| Identity and tenancy | identity-access, organizations, billing-plans, audit, files, notifications |
| Commerce | catalog, inventory, purchasing, customers, sales, orders-fulfillment, payments |
| Finance | accounting, tax |
| Growth | rewards (campaigns, rule engine, coupons, vouchers, claims, redemption), engagement (draws, gifts, instant win, loyalty, referrals), marketplace, reviews, reporting |
| Platform | platform-admin |

Shared kernel (`@pravah/kernel`): Money, Currency, Percentage, Quantity, branded ids, Result, DomainError, Clock, DateRange, Pagination, Email, Phone, plus the Logger, IdGenerator and RandomnessSource ports.

```mermaid
flowchart TB
  subgraph Kernel
    K[kernel] --- E[events]
  end
  subgraph Identity
    IA[identity-access] --> ORG[organizations] --> BP[billing-plans]
    AUD[audit]
    FIL[files]
    NOT[notifications]
  end
  subgraph Commerce
    CAT[catalog] --> INV[inventory]
    CUS[customers]
    TAX[tax]
    CAT --> SAL[sales]
    CUS --> SAL
    TAX --> SAL
    INV --> SAL
    CAT --> PUR[purchasing]
    SAL --> ORD[orders-fulfillment]
    SAL --> PAY[payments]
  end
  subgraph Finance
    ACC[accounting]
  end
  subgraph Growth
    SAL -.events.-> REW[rewards]
    REW --> ENG[engagement]
    CAT --> MKT[marketplace]
    ORG --> MKT
    CUS --> REV[reviews]
    REP[reporting]
  end
  PA[platform-admin] --> ORG
  PA --> BP
  SAL -.events.-> ACC
  PUR -.events.-> ACC
  PAY -.events.-> ACC
  REW -.events.-> ACC
  ENG -.events.-> ACC
  SAL -.events.-> NOT
  REW -.events.-> NOT
  ENG -.events.-> NOT
  ORD -.events.-> NOT
  SAL -.events.-> REP
  REW -.events.-> REP
```

Solid arrows: public API dependency (`@pravah/<module>` import). Dotted: domain events through the outbox.

## 4. Event flows

Example: an invoice is issued.

```mermaid
sequenceDiagram
  participant UI as Dashboard / POS
  participant SA as Server Action (web) / RPC (mobile)
  participant UC as sales.IssueInvoiceUseCase
  participant DB as Postgres (sales_issue_invoice)
  participant Q as pgmq domain_events
  participant W as Edge Function event-worker
  participant ACC as accounting handler
  participant REW as rewards handler
  participant NOT as notifications handler
  participant REP as reporting handler
  UI->>SA: issue(invoiceId, idempotencyKey)
  SA->>UC: execute
  UC->>UC: permission + entitlement checks, tax calc, totals
  UC->>DB: rpc sales_issue_invoice(...)
  DB->>DB: next_document_number, insert lines, stock issue, append_event(InvoiceIssued)
  DB-->>Q: message (same transaction)
  DB-->>UC: invoice snapshot
  UC-->>UI: Result.ok
  Q->>W: InvoiceIssued (at least once)
  W->>ACC: post journal (Dr AR / Cr Sales, Cr GST Output)
  W->>REW: evaluate active campaigns → RewardGranted, VoucherIssued
  W->>NOT: push "Invoice INV/2026-27/0042 issued" + "You earned a voucher"
  W->>REP: update sales aggregates
  W->>DB: processed_events (event_id, handler) per handler
```

Every handler is idempotent (processed_events) and the four handlers know nothing about each other. The catalog of events is in `docs/events.md` and `packages/events/src/catalog`.

## 5. Where logic runs

| Concern | Runs in |
| --- | --- |
| Domain rules, use cases, Zod contracts | Shared packages (Node, Deno, Hermes) |
| Atomic multi-table writes, caps, numbering, balanced journals | Postgres functions (ADR-0005) and constraints/triggers |
| Web BFF | Next.js Server Actions and Route Handlers |
| Mobile backend | Supabase RPC and Edge Functions |
| Event reactions | Edge Function `event-worker` draining pgmq |
| Scheduled work | pg_cron → pg_net → Edge Functions (campaign schedule, expiries, draws, recurring invoices, reminders, reconciliation, points expiry) |
| Payments status | Razorpay webhooks → `razorpay-webhook` Edge Function → `payment_events` → events |

## 6. Multi-tenancy and security model

- One database; every tenant row has `organization_id`; RLS on every table, deny by default (ADR-0006). Helpers `app.is_member`, `app.has_permission`, `app.has_branch_access` in the `app` schema.
- Permissions are checked in use cases and again in RLS and SQL functions.
- Customer identity is a separate relation from business membership (ADR-0008). A customer sees a business's invoices only after verifying the phone or email the business recorded.
- Secrets live in environment variables or Supabase Vault; the client bundles receive only `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` values.
- Signed QR payloads (HMAC) for invoices and vouchers; signed, expiring URLs for private files; Zod at every boundary; rate limits on auth, claims, code validation and search; CAPTCHA on public claim forms; CSP and security headers on web; SecureStore on mobile.
- Audit log of sensitive actions with before/after values, actor, IP or device.

## 7. Deployment topology

| Environment | Supabase project | Web | Mobile |
| --- | --- | --- | --- |
| local | `supabase start` (Docker) | `next dev` | Expo dev client on Android |
| staging | project `pravah-staging` | Vercel preview per PR | EAS internal build |
| production | project `pravah-prod` | Vercel production | Play Store + EAS Update |

Migrations apply through CI after review (`supabase db push`). Edge Functions deploy with `supabase functions deploy`. See `docs/runbooks/deploys.md`.

## 8. Scaling strategy

- Reads for dashboards and reports come from read models and materialized views refreshed by event handlers or pg_cron; heavy aggregates are never computed on page load.
- Public pages are statically regenerated with tag-based revalidation when a business changes data; edge-cached on Vercel.
- Lists are paginated by keyset cursors and virtualised in the UI; every query path has an index.
- Background work scales by adding worker invocations; pgmq visibility timeouts make concurrent workers safe.
- When a module outgrows the monolith, its package moves behind the same event transport and public API (ADR-0003).

## 9. Plans and entitlements

Plans are rows (`plans`, `plan_features`, `plan_limits`), editable by the platform admin. `EntitlementService` (billing-plans) answers `can(org, feature)` and `remaining(org, limit)`; the UI shows upgrade prompts at the exact moment a limit is hit, the application layer enforces, and SQL functions back the counters that matter (products, invoices per month, active campaigns).

## 10. Documentation map

- Module LLDs: `docs/modules/<module>.md`
- Events: `docs/events.md` · ERD: `docs/erd.md`
- ADRs: `docs/adr/` · Runbooks: `docs/runbooks/` · Extension guides: `docs/guides/`
