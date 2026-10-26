# Add a notification provider or channel

How to make the notifications module send through a real provider, or through a new kind of channel. The module is finished; read its design first: [docs/modules/notifications.md](../modules/notifications.md).

Two cases, with very different costs:

| Case | Example | What changes |
| --- | --- | --- |
| **A. A provider for an existing channel** | real email (the code comments name Resend or SES), SMS (a DLT-registered provider such as MSG91 or Kaleyra), WhatsApp Business Cloud API, or a different push service | one new adapter file, its tests, and the composition roots. No domain or use-case code changes |
| **B. A new channel type** | web push (the `later-web-push` TODO), Telegram | the channel list, preferences, planner, dispatcher, migration and event catalog of the module |

The channels today are `push`, `in_app`, `email`, `sms` and `whatsapp` (`CHANNELS` in `packages/modules/notifications/src/domain/channels.ts`). Push goes through `ExpoPushSender`; email, SMS and WhatsApp use `Unconfigured*Sender` stand-ins in production, which fail every send with `NOTIFICATION_PROVIDER_NOT_CONFIGURED` (recorded as a rejected delivery, never retried), and `Mock*Sender` in tests and local runs.

## A. A provider for an existing channel

### A1. Implement the sender port

The ports are in `packages/modules/notifications/src/domain/ports.ts`:

```ts
export interface EmailSender { readonly provider: string; send(message: EmailMessage): AsyncResult<SendReceipt> }
export interface SmsSender { readonly provider: string; send(message: TextMessage): AsyncResult<SendReceipt> }
export interface WhatsAppSender { readonly provider: string; send(message: TextMessage): AsyncResult<SendReceipt> }
export interface PushSender {
  readonly provider: string;
  send(messages: readonly PushMessage[]): AsyncResult<readonly PushTicket[]>;
  getReceipts(ids: readonly string[]): AsyncResult<readonly PushReceipt[]>;
}
```

Write the adapter in `packages/modules/notifications/src/infrastructure/providers/<provider>-<channel>-sender.ts` and follow `expo-push-sender.ts`, the one real provider so far:

- Take a `FetchLike` in the constructor instead of calling the global `fetch`, so the same adapter runs in Node (web), Deno (Edge Functions) and tests.
- Take the credentials as constructor options; the composition root reads them from validated environment variables. Never read `process.env` or `Deno.env` inside the adapter.
- Parse every provider response with Zod (allowed in infrastructure) and return `ok({ providerMessageId })` on success.
- Map failures to the dispatcher's semantics (`packages/modules/notifications/src/application/delivery-dispatcher.ts`, `sendText`): returning `NotificationErrors.ProviderNotConfigured(...)` marks the delivery rejected immediately (use it for missing credentials or a sender the provider has blocked); any other error is a transient failure, retried by `SendPending` until `MAX_SEND_ATTEMPTS` (3) and then failed.
- Set `provider` to a stable name (for example `'msg91-sms'`): it is stored on every delivery row.
- Export the class from `packages/modules/notifications/src/index.ts` and delete the TODO comment (tags `later-email-provider`, `later-sms-provider`, `later-whatsapp-business`) of the `Unconfigured*` stand-in it replaces (`pnpm todo:collect` keeps `docs/TODO.md` in step).

What the message carries: `EmailMessage` has `to`, `subject`, `text` and `deepLink`; `TextMessage` has `to` (E.164 phone) and `text`, already rendered in the user's locale (`en-IN` or `hi-IN`) from the template catalog. Provider rules belong in the adapter: Indian SMS needs DLT-registered sender ids and templates; WhatsApp Business sends approved template messages and needs the user's opt-in (consent is tracked by marketplace before an announcement event is published, not by this module).

### A2. Test it

- A push adapter must pass `pushSenderContract` from `@pravah/notifications/testing` (run with `describeContract` from `@pravah/testing`), as `packages/modules/notifications/src/infrastructure/providers/expo-push-sender.test.ts` does for Expo with a fake transport.
- Email, SMS and WhatsApp have no shared contract suite yet. Write adapter tests with a fake `FetchLike`: the request the provider receives (URL, headers, body), the success mapping to `providerMessageId`, a provider rejection, a transport error, and a malformed response. If a second adapter for the same channel appears, extract those tests into `src/infrastructure/__contracts__/<channel>-sender.contract.ts` and publish it through the `./testing` entry (ADR-0085 pattern).

```bash
pnpm --filter @pravah/notifications typecheck
pnpm --filter @pravah/notifications lint
pnpm --filter @pravah/notifications test
```

### A3. Wire it

`createSupabaseNotifications` (`packages/modules/notifications/src/infrastructure/factories.ts`) takes the senders as options and falls back to the unconfigured stand-ins:

```ts
const notifications = createSupabaseNotifications({
  client: asSupabaseLike(serviceClient),
  push: env.PUSH_PROVIDER === 'expo' ? new ExpoPushSender({ fetch, accessToken: env.EXPO_ACCESS_TOKEN }) : new MockPushSender(),
  sms: env.SMS_PROVIDER === 'msg91' ? new Msg91SmsSender({ fetch, authKey: env.MSG91_AUTH_KEY, senderId: env.MSG91_SENDER_ID }) : new MockSmsSender(),
});
```

Choose the adapter from environment variables in every composition root that sends: the worker (`supabase/functions/_shared/container.ts`, whose jobs `SendPending`, `SendDigests` and `ProcessReceipts` do most sending) and the web root (`apps/web/src/server/modules/`), whose env schema (`apps/web/src/env-schema.ts`, being built with the web shell) declares `EMAIL_PROVIDER`, `SMS_PROVIDER` and `WHATSAPP_PROVIDER` as `mock` only today: add the new value there, add the provider's variables to `.env.example`, and set them as Edge Function secrets and Vercel variables per environment ([deploys.md](../runbooks/deploys.md)). Switching providers is then a configuration change, as the SPEC requires.

Delivery receipts: only push has a receipt step (`ProcessReceipts` polls `getReceipts`). Providers that report delivery by webhook need a new endpoint and a use case that settles deliveries by `providerMessageId`; plan that as module work.

## B. A new channel type

Adding a channel touches the module in these places; do them together in one change with tests:

| Layer | File | Change |
| --- | --- | --- |
| Domain | `src/domain/channels.ts` | add the name to `CHANNELS` (the Zod `ChannelSchema` and the Supabase row schema derive from it) |
| Domain | `src/domain/ports.ts` | a sender port for the channel |
| Domain | `src/domain/preferences.ts` | its place in `CHANNEL_ORDER`, its rule in `resolveChannels`, and a preference toggle if users can switch it off (today `push`, `inApp` and `email` have toggles; SMS and WhatsApp follow the template) |
| Application | `src/application/plan-notification.ts` | which recipient address a delivery gets (a token, an address, a chat id) and the `providers` entry |
| Application | `src/application/delivery-dispatcher.ts` | the sender in `DeliveryDispatcherDeps` and `providers`, and its branch in `sendText` / `sendDirect` (or a batch path like push) |
| Infrastructure | `src/infrastructure/factories.ts`, `in-memory/mock-senders.ts` | the option, a mock sender and an unconfigured stand-in |
| Contracts | `src/contracts/templates/*.ts` | list the channel on the templates that should use it |
| Database | `supabase/migrations/20261021010600_notifications.sql` (before launch) or a new migration (after) | the `notification_deliveries.channel` check constraint; a preference column and the `notification_preferences_in_app_master` constraint if it has a toggle; pgTAP in `supabase/tests/notifications.sql` |
| Events | `packages/events/src/catalog/notifications.ts` | the `channels` enum of `NotificationDispatched` (the payload lists the channels) |
| Apps | web and mobile settings screens | the new preference toggle and its strings in both languages |

The dispatcher picks the sender per delivery with a conditional, which is why a new channel type is module work, while a new provider (case A) is not: the SPEC's goal "adding a notification channel needs no change to existing domain or use-case code" holds for providers of the five existing channels, not yet for new channel types. Web push is the planned first case: tokens with `platform = 'web'` are already stored and skipped by the planner (the `later-web-push` TODO in `plan-notification.ts`).

## Checklist

- [ ] Adapter in `src/infrastructure/providers/`, exported from `src/index.ts`, credentials injected.
- [ ] Tests: `pushSenderContract` for push; adapter tests for the others.
- [ ] Env values and secrets added for every environment; composition roots choose the adapter by env.
- [ ] The replaced `later-*` TODO comment removed and `pnpm todo:collect` run.
- [ ] `docs/modules/notifications.md` lists the provider under Ports.
