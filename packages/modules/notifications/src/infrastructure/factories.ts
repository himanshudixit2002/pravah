import { type AnyEventHandler, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  noopLogger,
  systemClock,
  type ActorContext,
  type Clock,
  type IdGenerator,
  type Logger,
} from '@pravah/kernel';
import { createSystemContext } from '../application/access';
import { DeliveryDispatcher } from '../application/delivery-dispatcher';
import { createNotificationHandlers, type HandlerDeps } from '../application/handlers';
import { NotificationService } from '../application/notification-service';
import { ListInboxQuery } from '../application/use-cases/list-inbox';
import { MarkAllReadUseCase, MarkReadUseCase } from '../application/use-cases/mark-read';
import { NotifyMemberInvitedUseCase } from '../application/use-cases/notify-member-invited';
import {
  GetPreferencesQuery,
  UpdatePreferencesUseCase,
} from '../application/use-cases/preferences';
import { ProcessReceiptsUseCase } from '../application/use-cases/process-receipts';
import { RegisterPushTokenUseCase } from '../application/use-cases/register-push-token';
import { ScheduleDrawRemindersUseCase } from '../application/use-cases/schedule-draw-reminders';
import { SendDigestsUseCase } from '../application/use-cases/send-digests';
import { SendPendingUseCase } from '../application/use-cases/send-pending';
import { UnregisterPushTokenUseCase } from '../application/use-cases/unregister-push-token';
import { UnreadCountQuery } from '../application/use-cases/unread-count';
import { createTemplateRegistry } from '../contracts/templates';
import {
  type CustomerUserLookup,
  type DeliveryLog,
  type DrawParticipantLookup,
  type EmailSender,
  type FollowerLookup,
  type NotificationRepository,
  type OrganizationLookup,
  type OrganizationMemberLookup,
  type PreferenceRepository,
  type PushSender,
  type PushTokenRepository,
  type SegmentAudienceLookup,
  type SmsSender,
  type UserContactLookup,
  type WhatsAppSender,
} from '../domain/ports';
import { type TemplateRegistry } from '../domain/templates';
import {
  InMemoryCustomerUserLookup,
  InMemoryDrawParticipantLookup,
  InMemoryFollowerLookup,
  InMemoryOrganizationLookup,
  InMemoryOrganizationMemberLookup,
  InMemorySegmentAudienceLookup,
  InMemoryUserContactLookup,
} from './in-memory/lookups';
import {
  MockEmailSender,
  MockPushSender,
  MockSmsSender,
  MockWhatsAppSender,
} from './in-memory/mock-senders';
import { InMemoryNotificationStore } from './in-memory/notification-store';
import { InMemoryPreferenceRepository } from './in-memory/preference-repository';
import { InMemoryPushTokenRepository } from './in-memory/push-token-repository';
import { type SupabaseLike } from './supabase/client';
import { SupabaseDeliveryLog } from './supabase/delivery-log';
import {
  SupabaseCustomerUserLookup,
  SupabaseOrganizationLookup,
  SupabaseOrganizationMemberLookup,
  SupabaseUserContactLookup,
} from './supabase/lookups';
import { SupabaseNotificationRepository } from './supabase/notification-repository';
import { SupabasePreferenceRepository } from './supabase/preference-repository';
import { SupabasePushTokenRepository } from './supabase/push-token-repository';
import {
  UnconfiguredEmailSender,
  UnconfiguredSmsSender,
  UnconfiguredWhatsAppSender,
} from './providers/unconfigured-senders';

/** Everything the module needs; the composition root provides adapters, the module wires the rest. */
export interface NotificationsModuleDeps {
  readonly notifications: NotificationRepository;
  readonly deliveries: DeliveryLog;
  readonly pushTokens: PushTokenRepository;
  readonly preferences: PreferenceRepository;
  readonly contacts: UserContactLookup;
  readonly organizations: OrganizationLookup;
  readonly members: OrganizationMemberLookup;
  readonly customers: CustomerUserLookup;
  readonly followers: FollowerLookup;
  readonly segments: SegmentAudienceLookup;
  readonly participants: DrawParticipantLookup;
  readonly push: PushSender;
  readonly email: EmailSender;
  readonly sms: SmsSender;
  readonly whatsapp: WhatsAppSender;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly templates?: TemplateRegistry;
  /** Context the event handlers use; defaults to the service role. */
  readonly systemContext?: ActorContext;
}

export interface NotificationsModule {
  readonly service: NotificationService;
  readonly dispatcher: DeliveryDispatcher;
  readonly templates: TemplateRegistry;
  readonly useCases: {
    readonly registerPushToken: RegisterPushTokenUseCase;
    readonly unregisterPushToken: UnregisterPushTokenUseCase;
    readonly markRead: MarkReadUseCase;
    readonly markAllRead: MarkAllReadUseCase;
    readonly updatePreferences: UpdatePreferencesUseCase;
    readonly sendPending: SendPendingUseCase;
    readonly sendDigests: SendDigestsUseCase;
    readonly processReceipts: ProcessReceiptsUseCase;
    readonly scheduleDrawReminders: ScheduleDrawRemindersUseCase;
    readonly notifyMemberInvited: NotifyMemberInvitedUseCase;
  };
  readonly queries: {
    readonly listInbox: ListInboxQuery;
    readonly unreadCount: UnreadCountQuery;
    readonly getPreferences: GetPreferencesQuery;
  };
  readonly handlers: readonly AnyEventHandler[];
  readonly handlerDeps: HandlerDeps;
}

/** Wires use cases, the service and the handlers from a set of adapters. */
export function createNotificationsModule(deps: NotificationsModuleDeps): NotificationsModule {
  const templates = deps.templates ?? createTemplateRegistry();
  const dispatcher = new DeliveryDispatcher({
    push: deps.push,
    email: deps.email,
    sms: deps.sms,
    whatsapp: deps.whatsapp,
    deliveries: deps.deliveries,
    pushTokens: deps.pushTokens,
    clock: deps.clock,
    logger: deps.logger,
  });
  const service = new NotificationService({
    templates,
    notifications: deps.notifications,
    pushTokens: deps.pushTokens,
    preferences: deps.preferences,
    contacts: deps.contacts,
    organizations: deps.organizations,
    dispatcher,
    clock: deps.clock,
    ids: deps.ids,
    logger: deps.logger,
  });
  const scheduleDrawReminders = new ScheduleDrawRemindersUseCase({
    service,
    participants: deps.participants,
    organizations: deps.organizations,
  });
  const notifyMemberInvited = new NotifyMemberInvitedUseCase({
    service,
    organizations: deps.organizations,
  });
  const handlerDeps: HandlerDeps = {
    service,
    organizations: deps.organizations,
    contacts: deps.contacts,
    notifyMemberInvited,
    members: deps.members,
    customers: deps.customers,
    followers: deps.followers,
    segments: deps.segments,
    participants: deps.participants,
    scheduleDrawReminders,
    systemContext: deps.systemContext ?? createSystemContext(deps.clock, deps.logger),
  };
  return {
    service,
    dispatcher,
    templates,
    useCases: {
      registerPushToken: new RegisterPushTokenUseCase({
        pushTokens: deps.pushTokens,
        ids: deps.ids,
      }),
      unregisterPushToken: new UnregisterPushTokenUseCase({ pushTokens: deps.pushTokens }),
      markRead: new MarkReadUseCase({ notifications: deps.notifications }),
      markAllRead: new MarkAllReadUseCase({ notifications: deps.notifications }),
      updatePreferences: new UpdatePreferencesUseCase({ preferences: deps.preferences }),
      sendPending: new SendPendingUseCase({
        templates,
        notifications: deps.notifications,
        deliveries: deps.deliveries,
        dispatcher,
      }),
      sendDigests: new SendDigestsUseCase({
        templates,
        notifications: deps.notifications,
        deliveries: deps.deliveries,
        contacts: deps.contacts,
        dispatcher,
        ids: deps.ids,
      }),
      processReceipts: new ProcessReceiptsUseCase({
        push: deps.push,
        deliveries: deps.deliveries,
        pushTokens: deps.pushTokens,
        logger: deps.logger,
      }),
      scheduleDrawReminders,
      notifyMemberInvited,
    },
    queries: {
      listInbox: new ListInboxQuery({ notifications: deps.notifications }),
      unreadCount: new UnreadCountQuery({ notifications: deps.notifications }),
      getPreferences: new GetPreferencesQuery({ preferences: deps.preferences }),
    },
    handlers: createNotificationHandlers(handlerDeps),
    handlerDeps,
  };
}

export interface InMemoryNotificationsOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly logger?: Logger;
  /** Receives `NotificationDispatched`; tests pass the harness bus. */
  readonly publisher?: EventPublisher;
  readonly systemContext?: ActorContext;
}

export interface InMemoryNotifications extends NotificationsModule {
  readonly fakes: {
    readonly store: InMemoryNotificationStore;
    readonly pushTokens: InMemoryPushTokenRepository;
    readonly preferences: InMemoryPreferenceRepository;
    readonly contacts: InMemoryUserContactLookup;
    readonly organizations: InMemoryOrganizationLookup;
    readonly members: InMemoryOrganizationMemberLookup;
    readonly customers: InMemoryCustomerUserLookup;
    readonly followers: InMemoryFollowerLookup;
    readonly segments: InMemorySegmentAudienceLookup;
    readonly participants: InMemoryDrawParticipantLookup;
    readonly push: MockPushSender;
    readonly email: MockEmailSender;
    readonly sms: MockSmsSender;
    readonly whatsapp: MockWhatsAppSender;
  };
}

/** The whole module on fakes: tests, demos and other modules' tests. */
export function createInMemoryNotifications(
  options: InMemoryNotificationsOptions = {},
): InMemoryNotifications {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const logger = options.logger ?? noopLogger;
  const fakes = {
    store: new InMemoryNotificationStore(ids, options.publisher ?? null),
    pushTokens: new InMemoryPushTokenRepository(),
    preferences: new InMemoryPreferenceRepository(),
    contacts: new InMemoryUserContactLookup(),
    organizations: new InMemoryOrganizationLookup(),
    members: new InMemoryOrganizationMemberLookup(),
    customers: new InMemoryCustomerUserLookup(),
    followers: new InMemoryFollowerLookup(),
    segments: new InMemorySegmentAudienceLookup(),
    participants: new InMemoryDrawParticipantLookup(),
    push: new MockPushSender(),
    email: new MockEmailSender(),
    sms: new MockSmsSender(),
    whatsapp: new MockWhatsAppSender(),
  };
  const module = createNotificationsModule({
    notifications: fakes.store,
    deliveries: fakes.store,
    pushTokens: fakes.pushTokens,
    preferences: fakes.preferences,
    contacts: fakes.contacts,
    organizations: fakes.organizations,
    members: fakes.members,
    customers: fakes.customers,
    followers: fakes.followers,
    segments: fakes.segments,
    participants: fakes.participants,
    push: fakes.push,
    email: fakes.email,
    sms: fakes.sms,
    whatsapp: fakes.whatsapp,
    clock,
    ids,
    logger,
    ...(options.systemContext ? { systemContext: options.systemContext } : {}),
  });
  return { ...module, fakes };
}

export interface SupabaseNotificationsOptions {
  readonly client: SupabaseLike;
  readonly push: PushSender;
  readonly email?: EmailSender;
  readonly sms?: SmsSender;
  readonly whatsapp?: WhatsAppSender;
  /** Marketplace and engagement provide these; until then the in-memory ones answer with nobody. */
  readonly followers?: FollowerLookup;
  readonly segments?: SegmentAudienceLookup;
  readonly participants?: DrawParticipantLookup;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly logger?: Logger;
  readonly systemContext?: ActorContext;
}

/** Production wiring over a supabase-js client (service role for the worker, user session for the apps). */
export function createSupabaseNotifications(
  options: SupabaseNotificationsOptions,
): NotificationsModule {
  const db = options.client;
  return createNotificationsModule({
    notifications: new SupabaseNotificationRepository(db),
    deliveries: new SupabaseDeliveryLog(db),
    pushTokens: new SupabasePushTokenRepository(db),
    preferences: new SupabasePreferenceRepository(db),
    contacts: new SupabaseUserContactLookup(db),
    organizations: new SupabaseOrganizationLookup(db),
    members: new SupabaseOrganizationMemberLookup(db),
    customers: new SupabaseCustomerUserLookup(db),
    followers: options.followers ?? new InMemoryFollowerLookup(),
    segments: options.segments ?? new InMemorySegmentAudienceLookup(),
    participants: options.participants ?? new InMemoryDrawParticipantLookup(),
    push: options.push,
    email: options.email ?? new UnconfiguredEmailSender(),
    sms: options.sms ?? new UnconfiguredSmsSender(),
    whatsapp: options.whatsapp ?? new UnconfiguredWhatsAppSender(),
    clock: options.clock ?? systemClock,
    ids: options.ids ?? new CryptoIdGenerator(),
    logger: options.logger ?? noopLogger,
    ...(options.systemContext ? { systemContext: options.systemContext } : {}),
  });
}
