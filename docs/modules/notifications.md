# notifications

Wave 1 · `@pravah/notifications` · migration `20261021010600_notifications.sql` · pgTAP `supabase/tests/notifications.sql`

## Responsibilities

One `NotificationService` that every other module reaches through domain events (and, for invites, through the public API). It owns:

- the typed, versioned template catalog (no magic strings; `en-IN` and `hi-IN` for every template),
- per-user, per-category preferences with quiet hours (user zone, else organization zone, else IST),
- the in-app inbox (keyset paging, unread counts, mark read),
- channel fan-out: push through Expo, email/SMS/WhatsApp through ports (mocks now),
- delivery tracking per (notification, channel, recipient) with an explicit state machine,
- the push token registry (one token belongs to one user; tokens move with the login),
- digests (batched templates become one push per device per window),
- the worker jobs: `SendPending`, `SendDigests`, `ProcessReceipts`, `ScheduleDrawReminders`.

It does **not** decide consent or frequency caps for announcements (marketplace does, before publishing the event) and it does not own user profile preferences (identity-access).

## Entities and invariants

| Entity | Key fields | Invariants |
| --- | --- | --- |
| `Notification` | id, userId, organizationId?, templateKey, templateVersion, category, title, body, deepLink, data, readAt, createdAt, scheduledFor, dedupeKey, batchId | Rendered once at enqueue (the inbox never re-renders). `visibleAt = scheduledFor ?? createdAt`: deferred rows surface in the inbox and count as unread only once due. Same `dedupeKey` for one user inside the window collapses onto the earlier row (serialised by an advisory lock in SQL). |
| `Delivery` | id, notificationId, channel, provider, recipient, providerMessageId, status, error, attempts, sentAt, receiptCheckedAt | One row per recipient (a device token, an email address). `in_app` is `delivered` on insert. Transient failures stay `queued` until `MAX_SEND_ATTEMPTS` (3). Terminal: `delivered`, `invalid_token`. |
| `PushToken` | id, userId, token (unique), platform, deviceId, appVersion, lastSeenAt, invalidatedAt | Mobile tokens must match `Expo(nent)?PushToken[...]`. Re-registering a token moves it to the current user and clears `invalidatedAt`. Logout and `DeviceNotRegistered` set `invalidatedAt`. |
| `NotificationPreference` | userId, category, push, inApp, email, quietHours{start,end}, timezone | `inApp` is the category master switch: `push`/`email` cannot be on without it (checked in domain and by a DB constraint). Quiet hours are `HH:MM`, start ≠ end, may cross midnight. Timezone must be a valid IANA zone. Missing rows mean defaults (push + inbox on, email off). |
| `TemplateDefinition` | key, version, category, channels, priority, digest, parseParams, render | Keys come from `TEMPLATE_KEYS`; the catalog must define every key (`satisfies` check). `high` priority bypasses quiet hours and digests. Params are Zod schemas (in `contracts/templates`, because the domain layer is Zod-free). |

Categories: `orders`, `claims`, `vouchers`, `draws`, `inventory`, `invoices`, `plan`, `team`, `security`, `announcements`.

### Template catalog

| Key | To | Category | Channels | Notes |
| --- | --- | --- | --- | --- |
| `order.status_changed` | customer | orders | push, in_app | body per status, tracking URL when shipped |
| `claim.submitted` | members with `claim.review` | claims | push, in_app | flags `requiresReview` + risk score |
| `claim.approved` / `claim.rejected` | customer | claims | push, in_app | rejection always carries its reason |
| `voucher.issued` | customer | vouchers | push, in_app | value + validity |
| `voucher.expiring` | customer | vouchers | push, in_app | scheduled 48 h before expiry; cancelled on redeem/revoke |
| `voucher.expired` | customer | vouchers | in_app | inbox only |
| `draw.reminder` | participants | draws | push, in_app | scheduled 1 h before the draw |
| `draw.completed` | participants | draws | push, in_app | |
| `winner.announced` | winner | draws | push, in_app | **high** priority |
| `prize.claim_reminder` | winner | draws | push, in_app | scheduled 24 h before the claim deadline |
| `stock.low` | members with `inventory.view` | inventory | push, in_app | **digest** (60 min) |
| `invoice.overdue` | members with `invoice.view` | invoices | push, in_app | **digest** (60 min) |
| `invoice.issued` | linked customer | invoices | push, in_app | |
| `payment.received` | members with `invoice.view` | invoices | push, in_app | |
| `plan.limit_reached` | members with `billing.manage` | plan | push, in_app | |
| `member.invited` | invitee | team | push, in_app, email | existing accounts: inbox + push + email; strangers: email with the accept link (`/invite/<token>`) |
| `login.new_device` | user | security | push, in_app, email | **high** priority |
| `announcement.published` | followers / segment | announcements | push, in_app | |

Deep links are app route paths (`/orders/:id`, `/business/:orgId/claims/:id`, ...), built by `deepLinks` so screens and templates never drift.

## Ports

| Port | Purpose | Adapters |
| --- | --- | --- |
| `NotificationRepository` | enqueue (unit of work), inbox paging, mark read, unread count, due scan, batch assignment, cancel pending | `InMemoryNotificationStore`, `SupabaseNotificationRepository` |
| `DeliveryLog` | queued/awaiting-receipt lookups, bulk save | `InMemoryNotificationStore`, `SupabaseDeliveryLog` |
| `PushTokenRepository` | register (upsert by token), unregister, active tokens per users, invalidate | `InMemoryPushTokenRepository`, `SupabasePushTokenRepository` |
| `PreferenceRepository` | per-user/per-category rows | `InMemoryPreferenceRepository`, `SupabasePreferenceRepository` |
| `PushSender` | `send(messages) → tickets`, `getReceipts(ids)` | `ExpoPushSender` (fetch injected, chunks of 100 / 300), `MockPushSender` |
| `EmailSender`, `SmsSender`, `WhatsAppSender` | one message at a time | `Mock*`, `Unconfigured*` (fail with `ProviderNotConfigured`; `TODO(later-email-provider)`, `TODO(later-sms-provider)`, `TODO(later-whatsapp-business)`) |
| `OrganizationMemberLookup` | members holding a permission | in-memory, Supabase (`notifications_member_user_ids`) |
| `CustomerUserLookup` | customerId → userId | in-memory, Supabase (`notifications_customer_users`, `to_regclass`-guarded) |
| `UserContactLookup` | email, phone, locale, zone; reverse lookup email/phone → user | in-memory, Supabase (`notifications_user_contacts` reads `user_profiles` when present; `notifications_user_by_contact`) |
| `OrganizationLookup` | name + timezone | in-memory, Supabase (`organizations`) |
| `FollowerLookup`, `SegmentAudienceLookup` | announcement audiences | in-memory now; marketplace provides the real ones |
| `DrawParticipantLookup` | entrants of a draw | in-memory now; engagement provides the real one |

Contract suites (`src/infrastructure/__contracts__`) run against the in-memory adapters, `MockPushSender`, `ExpoPushSender` with a fake Expo, and the Supabase adapters over `FakeSupabase` (a scripted stand-in for supabase-js that reproduces the query semantics and the SQL functions).

## Use cases and service

- `NotificationService.notify({ templateKey, params, userId | userIds, organizationId?, dedupeKey?, dedupeWindowMs?, scheduledFor?, correlationId?, causationId? })`: resolves template and params, loads preferences/contacts/tokens/organization in one round, plans per recipient (`planNotification`: explicit schedule → digest window → quiet hours; `high` skips the last two), enqueues atomically, dispatches what is due now. Returns one result per recipient: `dispatched | scheduled | deduplicated | category_disabled | no_channels`.
- `NotificationService.cancelScheduled(userId, dedupeKey)`: drops not-yet-visible reminders.
- `DeliveryDispatcher`: turns queued deliveries into provider calls; per-message errors become delivery states, transport failures leave rows queued; `DeviceNotRegistered`/`InvalidToken` retire the token.
- User use cases (`execute(input, ctx)`): `RegisterPushToken`, `UnregisterPushToken`, `ListInbox` (keyset), `MarkRead`, `MarkAllRead`, `UnreadCount`, `GetPreferences`, `UpdatePreferences`.
- Jobs (service role or `notification.dispatch`): `SendPending` (due non-digest rows + retries), `SendDigests` (groups due digest rows per user, one push per device, other channels individually), `ProcessReceipts` (≥ 15 min after send; gives up after 24 h), `ScheduleDrawReminders` (idempotent per draw via dedupe).
- `NotifyMemberInvited` (`team.manage`): the full treatment for an invitee who already has an account; the `MemberInvited` handler calls it as the inviter, or falls back to `NotificationService.notifyContact` (direct email/SMS, no inbox row, tracked by organizations' invite row) when nobody owns the email/phone.

## State machines

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> sent: send_ok
  queued --> queued: send_failed (attempts < 3)
  queued --> failed: send_rejected / attempts exhausted
  queued --> invalid_token: token_invalid
  sent --> delivered: receipt_ok
  sent --> failed: receipt_failed
  sent --> invalid_token: token_invalid
  failed --> queued: retry
  delivered --> [*]
  invalid_token --> [*]
```

Notification lifecycle (no explicit column; derived): `pending` while `scheduledFor > now` → `visible` → `read` (`readAt`), and `batched` once `batchId` is set by a digest.

## Main flow

```mermaid
sequenceDiagram
  participant W as event-worker
  participant H as notifications handler
  participant S as NotificationService
  participant DB as Postgres (notifications_enqueue)
  participant D as DeliveryDispatcher
  participant E as Expo Push API
  W->>H: OrderStatusChanged
  H->>H: customerId → userId (CustomerUserLookup), org name
  H->>S: notify(order.status_changed, params, userId, dedupeKey)
  S->>S: preferences, contacts, tokens, org timezone
  S->>S: planNotification: channels, locale render, schedule
  S->>DB: rpc notifications_enqueue(row, deliveries, dedupeSince)
  DB->>DB: advisory lock, dedupe check, insert rows, append_event(NotificationDispatched)
  DB-->>S: {notification, deliveries, deduplicated}
  alt scheduledFor is null
    S->>D: dispatch([{notification, deliveries}])
    D->>E: POST /push/send (≤100 messages)
    E-->>D: tickets
    D->>DB: deliveries → sent / failed / invalid_token; invalidate tokens
  else deferred (quiet hours, digest, reminder)
    Note over S,DB: SendPending / SendDigests pick it up when due
  end
  S-->>H: report
```

Receipts: `ProcessReceipts` polls `/push/getReceipts` for deliveries sent ≥ 15 minutes ago, settles them (`delivered`, `failed`, `invalid_token`) and drops dead tokens.

## Tables and RLS

| Table | Purpose | RLS |
| --- | --- | --- |
| `push_tokens` | device registry (`token` unique) | owner: select/insert/update/delete on `user_id = auth.uid()` |
| `notifications` | inbox + delivery anchor; `visible_at` generated | owner: select; update limited to `read_at` (column grant); inserts by service role only |
| `notification_preferences` | pk `(user_id, category)`; quiet-hour and master-switch constraints | owner: all |
| `notification_deliveries` | one row per (notification, channel, recipient) | no policies, no grants to users: worker only |

Indexes: inbox keyset `(user_id, visible_at desc, id desc)`, unread partial, dedupe partial, scheduled partial, queued deliveries partial, awaiting-receipt partial.

SQL functions: `notifications_mark_read(uuid[])`, `notifications_mark_all_read()`, `notifications_unread_count()`, `notifications_register_push_token(...)` (upsert by token, moves ownership), `notifications_unregister_push_token(text)` for `authenticated`; `notifications_enqueue(...)`, `notifications_due(now, limit)`, `notifications_member_user_ids(org, permission)`, `notifications_user_contacts(uuid[])`, `notifications_user_by_contact(email, phone)`, `notifications_customer_users(uuid[])` for `service_role`. Functions raise `CODE: message`; adapters map the code (`mapSupabaseError`).

New permission: `notification.dispatch` (run delivery jobs).

### Grants

Supabase's default privileges grant `EXECUTE` on every new public function, and every privilege on every new table, to `anon`, `authenticated` and `service_role` directly (not through `PUBLIC`). The migration revokes every function and table by name from all of them and grants back exactly its callers; the pgTAP grant matrix lists every `notifications_*` function (an unlisted one fails) and checks the table and column privileges.

| Object | anon | authenticated | service_role |
| --- | --- | --- | --- |
| user functions (`notifications_mark_read`, `notifications_mark_all_read`, `notifications_unread_count`, `notifications_register_push_token`, `notifications_unregister_push_token`) | no | execute | no (they act on `auth.uid()` only) |
| worker functions (`notifications_enqueue`, `notifications_due`, `notifications_member_user_ids`, `notifications_user_contacts`, `notifications_user_by_contact`, `notifications_customer_users`) | no | no | execute (they read contacts and memberships across users and tenants) |
| `push_tokens`, `notification_preferences` | none | select, insert, update, delete | all (bypasses RLS) |
| `notifications` | none | select, update of `read_at` only | all |
| `notification_deliveries` | none | none | all |

## Events

Published: `NotificationDispatched` (from `notifications_enqueue`, same transaction; the in-memory store publishes through the injected `EventPublisher`).

Consumed (handler name → event): `notifications.order-status-changed`, `notifications.claim-submitted`, `notifications.claim-approved`, `notifications.claim-rejected`, `notifications.voucher-issued`, `notifications.voucher-expired`, `notifications.voucher-redeemed`, `notifications.voucher-revoked` (cancel the expiry nudge), `notifications.draw-scheduled`, `notifications.draw-completed`, `notifications.winner-announced`, `notifications.stock-low`, `notifications.invoice-overdue`, `notifications.invoice-payment-recorded`, `notifications.plan-limit-reached`, `notifications.new-login-detected`, `notifications.announcement-published`, `notifications.invoice-issued`, `notifications.member-invited`.

Every handler is idempotent twice over: the dispatcher's processed-event store, plus a dedupe key per business fact (`order.status:<orderId>:<status>`, `claim.submitted:<claimId>`, ...).

## Composition

- `createInMemoryNotifications({ clock, ids, logger, publisher })`: everything on fakes, with `fakes.*` exposed for tests and demos.
- `createSupabaseNotifications({ client, push, email?, sms?, whatsapp?, followers?, segments?, participants?, ... })`: production wiring; `asSupabaseLike(client)` bridges the supabase-js client.
- `createNotificationsModule(deps)`: explicit wiring for custom setups. The result exposes `service`, `dispatcher`, `useCases`, `queries`, `handlers` and `handlerDeps`.

## Extension points

- New channel: implement the sender port, add the channel to `CHANNELS` and the preference toggle, list it on templates. The dispatcher's fan-out is per channel; no switch over providers elsewhere.
- New template: add the key to `TEMPLATE_KEYS`, define it in `contracts/templates` (the `satisfies` check fails until it exists), add a sample to the catalog test.
- New audience: implement a lookup port (`FollowerLookup` pattern) and pass it through `createSupabaseNotifications`.
- Web push: tokens with `platform = 'web'` are stored but skipped at fan-out (`TODO(later-web-push)`).

## Open items

- `TODO(later-email-provider)`, `TODO(later-sms-provider)`, `TODO(later-whatsapp-business)`: real senders behind the existing ports.
- `TODO(later-web-push)`: a Web Push sender and token validation.
- Digest pushes are not retried on transient failure (batched rows leave the due scan); single sends are retried up to three times by `SendPending`.
- Concurrent workers: a notification is dispatched by the caller that enqueued it; the due scan only returns scheduled rows and rows with a failed attempt, so overlapping job runs cannot double-send a fresh row. Two overlapping `SendPending` runs could still both pick the same due row; run the jobs on a single pg_cron schedule.
