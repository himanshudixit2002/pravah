# notifications brief

Wave 1 · `@pravah/notifications` · migration `20261021010600_notifications.sql` · pgTAP `supabase/tests/notifications.sql` · LLD `docs/modules/notifications.md` · ADR range 0123-0124

## Scope (SPEC: Notification service; Push details; System notifications; Announcements consent/frequency caps are marketplace's, but delivery is yours)

One `NotificationService` with channels push (Expo), in-app inbox, email/SMS/WhatsApp through adapters (mock now). Typed, versioned template catalog (no magic strings), per-category user preferences, quiet hours (org timezone or user timezone), batching into digests, delivery tracking, push token registry with RLS, `ExpoPushSender` that batches (100 per request), checks receipts and removes invalid tokens (`DeviceNotRegistered`), deep links to the exact screen, unread counts, mark read.

## Depends on

Foundation. Consumes many events (see below). identity-access profile preferences are separate; you own notification preferences.

## Public API (minimum)

- Template catalog: `src/domain/templates.ts` with `defineTemplate(key, version, { category, channels, render(params, locale) → { title, body, deepLink, data } })` for: `order.status_changed`, `claim.approved`, `claim.rejected`, `claim.submitted` (to business), `voucher.issued`, `voucher.expiring`, `draw.reminder`, `draw.completed`, `winner.announced`, `stock.low`, `invoice.overdue`, `invoice.issued` (to customer), `payment.received`, `plan.limit_reached`, `member.invited`, `login.new_device`, `announcement.published`, `prize.claim_reminder`. Params are Zod-typed; both `en-IN` and `hi-IN` strings (Hindi may be short but real).
- Ports: `PushSender` (send(batch) → receipts), `PushTokenRepository`, `NotificationRepository` (inbox), `PreferenceRepository`, `EmailSender`, `SmsSender`, `WhatsAppSender` (mock adapters only, with `TODO(later-email-provider)` etc. in the real-adapter stubs), `DeliveryLog`.
- Adapters: `ExpoPushSender` (HTTP to `https://exp.host/--/api/v2/push/send`, batching, receipts via `/getReceipts`, error mapping, uses injected `fetch`), `MockPushSender` (records), contract suite for `PushSender`.
- `NotificationService.notify({ userId | userIds, templateKey, params, organizationId?, dedupeKey? })`: resolves preferences, quiet hours (defer to next window by writing `scheduled_for`), channel fan-out, inbox row always written (unless category disabled), delivery log rows, dedupe by key within 24 h.
- Use cases: `RegisterPushToken` (user, token, platform, deviceId; unregister on logout), `UnregisterPushToken`, `ListInbox` (keyset), `MarkRead`/`MarkAllRead`, `UnreadCount`, `UpdatePreferences` (per category: push/in_app/email, quiet hours), `SendDigests` (job: groups batched notifications per user), `ProcessReceipts` (job), `SendPending` (job: scheduled_for ≤ now).
- Event handlers for: `OrderStatusChanged`, `ClaimSubmitted` (notify business members with `claim.review`), `ClaimApproved`, `ClaimRejected`, `VoucherIssued`, `VoucherExpired` (no push, inbox only), `DrawScheduled` (participants reminder is a job: expose `ScheduleDrawReminders`), `DrawCompleted`, `WinnerAnnounced`, `StockLow` (members with `inventory.view`), `InvoiceOverdue`, `InvoicePaymentRecorded`, `PlanLimitReached`, `MemberInvited`, `NewLoginDetected`, `AnnouncementPublished` (followers: needs a `FollowerLookup` port implemented by marketplace later; define the port here with an in-memory impl), `InvoiceIssued` (customer linked? needs `CustomerUserLookup` port: customerId → userId; define port, in-memory impl, Supabase impl reads `public.customers.user_id` guarded with `to_regclass`).
- Member lookup port `OrganizationMemberLookup` (orgId, permission) → userIds (Supabase impl via `organization_members` + roles).
- Contracts: `NotificationDto`, `PreferencesDto`, `RegisterPushTokenInput`.

## Tables

- `push_tokens` (id, user_id, token unique, platform android|ios|web, device_id, app_version, last_seen_at, invalidated_at, created_at).
- `notifications` (id, user_id, organization_id null, template_key, template_version, category, title, body, deep_link, data jsonb, read_at, created_at, scheduled_for, dedupe_key, batch_id). Index (user_id, created_at desc) and partial on unread.
- `notification_preferences` (user_id, category, push bool, in_app bool, email bool, quiet_hours_start time, quiet_hours_end time, timezone, pk(user_id, category)).
- `notification_deliveries` (id, notification_id, channel, provider, provider_message_id, status queued|sent|delivered|failed|invalid_token, error, attempts, sent_at, receipt_checked_at).

## RLS

Users read/update their own rows; inserts by service role (handlers run in the worker) and by the user for tokens/preferences.

## SQL functions

- `notifications_mark_read(p_ids uuid[])`, `notifications_unread_count()`, `notifications_register_push_token(...)` (upsert by token; moves token to current user if it belonged to another user).

## Tests

Template rendering in both locales for every template (snapshot-free: assert params interpolated), preference/quiet-hour resolution with FixedClock across the IST boundary, dedupe, Expo batching with a fake fetch (chunks of 100, receipt handling removes invalid tokens), every handler with sample payloads. pgTAP: isolation (user A cannot read user B's inbox/tokens), unread count, token re-registration moves ownership.
