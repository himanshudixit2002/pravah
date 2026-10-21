import {
  ok,
  type AsyncResult,
  type Clock,
  type IdGenerator,
  type Logger,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type TemplateParams } from '../contracts/templates';
import { type Channel } from '../domain/channels';
import { type NotificationId } from '../domain/ids';
import { DEFAULT_DEDUPE_WINDOW_MS } from '../domain/notification';
import {
  type EnqueueResult,
  type NotificationRepository,
  type OrganizationLookup,
  type OrganizationSummary,
  type PreferenceRepository,
  type PushTokenRepository,
  type UserContactLookup,
} from '../domain/ports';
import { preferenceFor, type PreferenceMap } from '../domain/preferences';
import { type PushToken } from '../domain/push-token';
import { DEFAULT_LOCALE, type Locale } from '../domain/locale';
import { type TemplateKey, type TemplateRegistry } from '../domain/templates';
import { type DeliveryDispatcher, type DispatchItem } from './delivery-dispatcher';
import { planNotification } from './plan-notification';

const EMPTY_PREFERENCES: PreferenceMap = new Map();

export interface NotifyRequest<K extends TemplateKey = TemplateKey> {
  readonly templateKey: K;
  readonly params: TemplateParams<K>;
  readonly userId?: UserId;
  readonly userIds?: readonly UserId[];
  readonly organizationId?: OrganizationId | null;
  /** Same key for the same user within the window collapses onto the earlier notification. */
  readonly dedupeKey?: string;
  readonly dedupeWindowMs?: number;
  /** Earliest moment to deliver (reminders). Quiet hours and digests may push it later. */
  readonly scheduledFor?: Date;
  readonly correlationId?: string;
  readonly causationId?: string;
}

export type NotifyStatus =
  'dispatched' | 'scheduled' | 'deduplicated' | 'category_disabled' | 'no_channels';

export interface NotifyUserResult {
  readonly userId: UserId;
  readonly status: NotifyStatus;
  readonly notificationId: NotificationId | null;
  readonly channels: readonly Channel[];
}

export interface NotifyReport {
  readonly templateKey: TemplateKey;
  readonly results: readonly NotifyUserResult[];
}

export interface NotificationServiceDeps {
  readonly templates: TemplateRegistry;
  readonly notifications: NotificationRepository;
  readonly pushTokens: PushTokenRepository;
  readonly preferences: PreferenceRepository;
  readonly contacts: UserContactLookup;
  readonly organizations: OrganizationLookup;
  readonly dispatcher: DeliveryDispatcher;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
}

/**
 * The one entry point for sending anything: resolves the template, each recipient's preferences, quiet
 * hours and digest window, writes the inbox row plus delivery rows atomically, and dispatches whatever
 * is due right now. Handlers and jobs never talk to senders directly.
 */
export class NotificationService {
  constructor(private readonly deps: NotificationServiceDeps) {}

  async notify<K extends TemplateKey>(request: NotifyRequest<K>): AsyncResult<NotifyReport> {
    const template = this.deps.templates.require(request.templateKey);
    if (!template.ok) return template;
    const params = template.value.parseParams(request.params);
    if (!params.ok) return params;

    const userIds = [
      ...new Set([...(request.userIds ?? []), ...(request.userId ? [request.userId] : [])]),
    ];
    if (userIds.length === 0) {
      this.deps.logger.debug('notify called without recipients', {
        templateKey: request.templateKey,
      });
      return ok({ templateKey: request.templateKey, results: [] });
    }
    const organizationId = request.organizationId ?? null;
    const now = this.deps.clock.now();

    const [preferences, contacts, tokens, organizations] = await Promise.all([
      this.deps.preferences.findByUsers(userIds),
      this.deps.contacts.findContacts(userIds),
      template.value.channels.includes('push')
        ? this.deps.pushTokens.findActiveByUsers(userIds)
        : Promise.resolve(ok<readonly PushToken[]>([])),
      organizationId
        ? this.deps.organizations.findSummaries([organizationId])
        : Promise.resolve(ok<ReadonlyMap<OrganizationId, OrganizationSummary>>(new Map())),
    ]);
    if (!preferences.ok) return preferences;
    if (!contacts.ok) return contacts;
    if (!tokens.ok) return tokens;
    if (!organizations.ok) return organizations;
    const organizationTimezone = organizationId
      ? (organizations.value.get(organizationId)?.timezone ?? null)
      : null;

    const results: NotifyUserResult[] = [];
    const immediate: DispatchItem[] = [];
    for (const userId of userIds) {
      const plan = planNotification({
        template: template.value,
        params: params.value,
        userId,
        organizationId,
        preference: preferenceFor(
          preferences.value.get(userId) ?? EMPTY_PREFERENCES,
          userId,
          template.value.category,
        ),
        contact: contacts.value.get(userId) ?? null,
        tokens: tokens.value.filter((t) => t.userId === userId),
        organizationTimezone,
        dedupeKey: request.dedupeKey ?? null,
        requestedAt: request.scheduledFor ?? null,
        now,
        providers: this.deps.dispatcher.providers,
        ids: this.deps.ids,
      });
      if (plan.kind === 'skip') {
        results.push({ userId, status: plan.reason, notificationId: null, channels: [] });
        continue;
      }
      const enqueued = await this.deps.notifications.enqueue({
        notification: plan.notification,
        deliveries: plan.deliveries,
        dedupeSince: request.dedupeKey
          ? new Date(now.getTime() - (request.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS))
          : null,
        correlationId: request.correlationId ?? `notify:${plan.notification.id}`,
        causationId: request.causationId ?? null,
      });
      if (!enqueued.ok) return enqueued;
      results.push(this.describe(userId, enqueued.value));
      if (!enqueued.value.deduplicated && enqueued.value.notification.scheduledFor === null) {
        immediate.push({
          notification: enqueued.value.notification,
          deliveries: enqueued.value.deliveries,
        });
      }
    }

    if (immediate.length > 0) {
      const dispatched = await this.deps.dispatcher.dispatch(immediate);
      if (!dispatched.ok) return dispatched;
    }
    return ok({ templateKey: request.templateKey, results });
  }

  /**
   * Sends a template to an email or phone that has no account yet (an invitee). Nothing is written to
   * the inbox or the delivery log; the caller (organizations' invite row) tracks the outcome.
   */
  async notifyContact<K extends TemplateKey>(request: {
    readonly templateKey: K;
    readonly params: TemplateParams<K>;
    readonly email: string | null;
    readonly phone: string | null;
    readonly locale?: Locale;
  }): AsyncResult<{ readonly sent: readonly { channel: Channel; providerMessageId: string }[] }> {
    const template = this.deps.templates.require(request.templateKey);
    if (!template.ok) return template;
    const params = template.value.parseParams(request.params);
    if (!params.ok) return params;
    const rendered = template.value.render(params.value, request.locale ?? DEFAULT_LOCALE);
    const sent: { channel: Channel; providerMessageId: string }[] = [];
    if (request.email && template.value.channels.includes('email')) {
      const id = await this.deps.dispatcher.sendDirect('email', request.email, rendered);
      if (!id.ok) return id;
      sent.push({ channel: 'email', providerMessageId: id.value });
    }
    if (request.phone && template.value.channels.includes('sms')) {
      const id = await this.deps.dispatcher.sendDirect('sms', request.phone, rendered);
      if (!id.ok) return id;
      sent.push({ channel: 'sms', providerMessageId: id.value });
    }
    if (sent.length === 0) {
      this.deps.logger.info('notifyContact had no reachable channel', {
        templateKey: request.templateKey,
      });
    }
    return ok({ sent });
  }

  /** Drops reminders that are no longer relevant (voucher redeemed before its expiry nudge). */
  async cancelScheduled(userId: UserId, dedupeKey: string): AsyncResult<number> {
    return this.deps.notifications.cancelPending(userId, dedupeKey, this.deps.clock.now());
  }

  private describe(userId: UserId, result: EnqueueResult): NotifyUserResult {
    const channels = [...new Set(result.deliveries.map((d) => d.channel))];
    const status: NotifyStatus = result.deduplicated
      ? 'deduplicated'
      : result.notification.scheduledFor
        ? 'scheduled'
        : 'dispatched';
    return { userId, status, notificationId: result.notification.id, channels };
  }
}
