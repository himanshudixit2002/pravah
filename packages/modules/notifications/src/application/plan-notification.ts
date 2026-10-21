import {
  DEFAULT_TIMEZONE,
  type IdGenerator,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { INBOX_PROVIDER } from '../domain/channels';
import { nextDigestSlot } from '../domain/digest';
import { DEFAULT_LOCALE } from '../domain/locale';
import { type NewNotification } from '../domain/notification';
import { type NewDelivery, type UserContact } from '../domain/ports';
import {
  isCategoryDisabled,
  resolveChannels,
  type NotificationPreference,
} from '../domain/preferences';
import { type PushToken } from '../domain/push-token';
import { quietHoursEnd } from '../domain/quiet-hours';
import { type TemplateDefinition } from '../domain/templates';

export interface PlanInput {
  readonly template: TemplateDefinition;
  /** Already validated by `template.parseParams`. */
  readonly params: unknown;
  readonly userId: UserId;
  readonly organizationId: OrganizationId | null;
  readonly preference: NotificationPreference;
  readonly contact: UserContact | null;
  readonly tokens: readonly PushToken[];
  readonly organizationTimezone: string | null;
  readonly dedupeKey: string | null;
  /** Explicit schedule (reminders). Quiet hours and digests are applied on top. */
  readonly requestedAt: Date | null;
  readonly now: Date;
  readonly providers: {
    readonly push: string;
    readonly email: string;
    readonly sms: string;
    readonly whatsapp: string;
  };
  readonly ids: IdGenerator;
}

export type NotificationPlan =
  | { readonly kind: 'skip'; readonly reason: 'category_disabled' | 'no_channels' }
  | {
      readonly kind: 'enqueue';
      readonly notification: NewNotification;
      readonly deliveries: readonly NewDelivery[];
    };

/**
 * Pure decision for one recipient: which channels, which recipients per channel, and when. Explicit
 * schedule first, then the digest window, then quiet hours; `high` priority skips the last two.
 */
export function planNotification(input: PlanInput): NotificationPlan {
  const { template, preference, now } = input;
  if (isCategoryDisabled(preference)) return { kind: 'skip', reason: 'category_disabled' };
  const channels = resolveChannels(template, preference);
  if (channels.length === 0) return { kind: 'skip', reason: 'no_channels' };

  const timezone =
    preference.timezone ??
    input.contact?.timezone ??
    input.organizationTimezone ??
    DEFAULT_TIMEZONE;
  const locale = input.contact?.locale ?? DEFAULT_LOCALE;
  const rendered = template.render(input.params, locale, { timezone });

  let at =
    input.requestedAt && input.requestedAt.getTime() > now.getTime() ? input.requestedAt : now;
  if (template.priority !== 'high') {
    if (template.digest) at = nextDigestSlot(at, template.digest.windowMinutes);
    if (preference.quietHours) at = quietHoursEnd(at, preference.quietHours, timezone) ?? at;
  }
  const scheduledFor = at.getTime() > now.getTime() ? at : null;

  const deliveries: NewDelivery[] = [];
  for (const channel of channels) {
    switch (channel) {
      case 'in_app':
        deliveries.push(delivery(input.ids, channel, INBOX_PROVIDER, null, 'delivered'));
        break;
      case 'push':
        for (const token of input.tokens) {
          // TODO(later-web-push): web tokens are stored but no sender exists for them yet.
          if (token.platform === 'web' || token.invalidatedAt !== null) continue;
          deliveries.push(
            delivery(input.ids, channel, input.providers.push, token.token, 'queued'),
          );
        }
        break;
      case 'email':
        if (input.contact?.email)
          deliveries.push(
            delivery(input.ids, channel, input.providers.email, input.contact.email, 'queued'),
          );
        break;
      case 'sms':
        if (input.contact?.phone)
          deliveries.push(
            delivery(input.ids, channel, input.providers.sms, input.contact.phone, 'queued'),
          );
        break;
      case 'whatsapp':
        if (input.contact?.phone)
          deliveries.push(
            delivery(input.ids, channel, input.providers.whatsapp, input.contact.phone, 'queued'),
          );
        break;
    }
  }

  return {
    kind: 'enqueue',
    notification: {
      id: input.ids.next<'NotificationId'>(),
      userId: input.userId,
      organizationId: input.organizationId,
      templateKey: template.key,
      templateVersion: template.version,
      category: template.category,
      title: rendered.title,
      body: rendered.body,
      deepLink: rendered.deepLink,
      data: { ...rendered.data, templateKey: template.key },
      createdAt: now,
      scheduledFor,
      dedupeKey: input.dedupeKey,
    },
    deliveries,
  };
}

function delivery(
  ids: IdGenerator,
  channel: NewDelivery['channel'],
  provider: string,
  recipient: string | null,
  status: NewDelivery['status'],
): NewDelivery {
  return { id: ids.next<'DeliveryId'>(), channel, provider, recipient, status };
}
