import {
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { type Channel } from './channels';
import { type Delivery, type DeliveryStatus } from './delivery';
import { type BatchId, type DeliveryId, type NotificationId, type PushTokenId } from './ids';
import { type Locale } from './locale';
import { type NewNotification, type Notification } from './notification';
import { type NotificationPreference, type PreferenceMap } from './preferences';
import { type PushMessage, type PushReceipt, type PushTicket } from './push';
import { type PushPlatform, type PushToken } from './push-token';

// ---------------------------------------------------------------------------------------------------
// Inbox + deliveries
// ---------------------------------------------------------------------------------------------------

export interface NewDelivery {
  readonly id: DeliveryId;
  readonly channel: Channel;
  readonly provider: string;
  readonly recipient: string | null;
  /** `delivered` for the inbox (it is complete on insert), `queued` for everything else. */
  readonly status: Extract<DeliveryStatus, 'queued' | 'delivered'>;
}

/** One unit of work: the inbox row, its delivery rows, the dedupe check and the `NotificationDispatched` event. */
export interface EnqueueCommand {
  readonly notification: NewNotification;
  readonly deliveries: readonly NewDelivery[];
  /** Collapse onto an existing notification with the same dedupe key created at or after this instant. */
  readonly dedupeSince: Date | null;
  readonly correlationId: string;
  readonly causationId: string | null;
}

export interface EnqueueResult {
  readonly notification: Notification;
  readonly deliveries: readonly Delivery[];
  /** True when an earlier notification was returned instead of creating a new one. */
  readonly deduplicated: boolean;
}

export interface InboxQuery {
  readonly limit: number;
  readonly cursor?: string;
  readonly unreadOnly?: boolean;
}

export interface NotificationRepository {
  enqueue(command: EnqueueCommand): AsyncResult<EnqueueResult>;
  findById(id: NotificationId): AsyncResult<Notification | null>;
  /** Keyset page of the user's visible notifications, newest first. */
  listInbox(userId: UserId, query: InboxQuery, now: Date): AsyncResult<Page<Notification>>;
  /** Returns how many rows changed; ids of other users are ignored. */
  markRead(userId: UserId, ids: readonly NotificationId[], at: Date): AsyncResult<number>;
  markAllRead(userId: UserId, at: Date): AsyncResult<number>;
  unreadCount(userId: UserId, now: Date): AsyncResult<number>;
  /**
   * Not-yet-batched notifications that need a send: scheduled ones whose time has come, plus immediate
   * ones a failed attempt left queued (`attempts > 0`). Oldest first by visibility.
   */
  findDue(now: Date, limit: number): AsyncResult<readonly Notification[]>;
  assignBatch(ids: readonly NotificationId[], batchId: BatchId): AsyncResult<void>;
  /** Removes not-yet-visible notifications with this dedupe key (a reminder that became moot). */
  cancelPending(userId: UserId, dedupeKey: string, now: Date): AsyncResult<number>;
}

export interface DeliveryLog {
  findByNotification(notificationId: NotificationId): AsyncResult<readonly Delivery[]>;
  findQueued(notificationIds: readonly NotificationId[]): AsyncResult<readonly Delivery[]>;
  /** Sent deliveries of one provider whose receipt was never checked, oldest first. */
  findAwaitingReceipts(
    provider: string,
    sentBefore: Date,
    limit: number,
  ): AsyncResult<readonly Delivery[]>;
  saveAll(deliveries: readonly Delivery[]): AsyncResult<void>;
}

// ---------------------------------------------------------------------------------------------------
// Push tokens + preferences
// ---------------------------------------------------------------------------------------------------

export interface RegisterTokenCommand {
  readonly id: PushTokenId;
  readonly userId: UserId;
  readonly token: string;
  readonly platform: PushPlatform;
  readonly deviceId: string | null;
  readonly appVersion: string | null;
  readonly at: Date;
}

export interface PushTokenRepository {
  /** Upsert by token. A token that belonged to another user moves to this one (shared device, new login). */
  register(command: RegisterTokenCommand): AsyncResult<PushToken>;
  /** Marks the token invalid when it belongs to the user; false when nothing matched. */
  unregister(userId: UserId, token: string, at: Date): AsyncResult<boolean>;
  findActiveByUsers(userIds: readonly UserId[]): AsyncResult<readonly PushToken[]>;
  /** Provider said the device is gone; returns how many tokens were invalidated. */
  invalidate(tokens: readonly string[], at: Date): AsyncResult<number>;
}

export interface PreferenceRepository {
  findByUser(userId: UserId): AsyncResult<readonly NotificationPreference[]>;
  findByUsers(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, PreferenceMap>>;
  upsert(preferences: readonly NotificationPreference[]): AsyncResult<void>;
}

// ---------------------------------------------------------------------------------------------------
// Senders (external providers)
// ---------------------------------------------------------------------------------------------------

export interface PushSender {
  readonly provider: string;
  /** One ticket per message, in order. Transport failures return an error; per-message failures are tickets. */
  send(messages: readonly PushMessage[]): AsyncResult<readonly PushTicket[]>;
  /** Receipts for ids the provider knows; ids still in flight are simply absent. */
  getReceipts(ids: readonly string[]): AsyncResult<readonly PushReceipt[]>;
}

export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly deepLink: string | null;
}

export interface TextMessage {
  readonly to: string;
  readonly text: string;
}

export interface SendReceipt {
  readonly providerMessageId: string;
}

export interface EmailSender {
  readonly provider: string;
  send(message: EmailMessage): AsyncResult<SendReceipt>;
}

export interface SmsSender {
  readonly provider: string;
  send(message: TextMessage): AsyncResult<SendReceipt>;
}

export interface WhatsAppSender {
  readonly provider: string;
  send(message: TextMessage): AsyncResult<SendReceipt>;
}

// ---------------------------------------------------------------------------------------------------
// Audience lookups (other modules answer these)
// ---------------------------------------------------------------------------------------------------

/** Members of an organization holding a permission (owners hold `*`). */
export interface OrganizationMemberLookup {
  findUserIdsWithPermission(
    organizationId: OrganizationId,
    permission: string,
  ): AsyncResult<readonly UserId[]>;
}

/** Implemented by marketplace (follows table); the in-memory version serves tests until then. */
export interface FollowerLookup {
  findFollowerUserIds(organizationId: OrganizationId): AsyncResult<readonly UserId[]>;
}

/** Implemented by marketplace/customers for targeted messages to a CRM segment. */
export interface SegmentAudienceLookup {
  findSegmentUserIds(
    organizationId: OrganizationId,
    segmentId: string,
  ): AsyncResult<readonly UserId[]>;
}

/** customerId -> userId for customers who linked their account; unlinked customers are absent. */
export interface CustomerUserLookup {
  findUserIds(customerIds: readonly CustomerId[]): AsyncResult<ReadonlyMap<CustomerId, UserId>>;
}

/** Implemented by engagement (draw entries); in-memory until then. */
export interface DrawParticipantLookup {
  findParticipantUserIds(drawId: string): AsyncResult<readonly UserId[]>;
}

export interface UserContact {
  readonly userId: UserId;
  readonly email: string | null;
  readonly phone: string | null;
  readonly locale: Locale;
  readonly timezone: string | null;
}

/** Email, phone, locale and zone per user (auth.users plus the identity profile when present). */
export interface UserContactLookup {
  findContacts(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, UserContact>>;
  /** The account behind an email or phone (invites address people, not ids); null when none exists. */
  findUserIdByContact(contact: {
    readonly email: string | null;
    readonly phone: string | null;
  }): AsyncResult<UserId | null>;
}

export interface OrganizationSummary {
  readonly id: OrganizationId;
  readonly name: string;
  readonly timezone: string;
}

export interface OrganizationLookup {
  findSummaries(
    ids: readonly OrganizationId[],
  ): AsyncResult<ReadonlyMap<OrganizationId, OrganizationSummary>>;
}
