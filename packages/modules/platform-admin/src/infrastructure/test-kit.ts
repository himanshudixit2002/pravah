import { asId, type OrganizationId, type UserId } from '@pravah/kernel';
import {
  type BlocklistEntry,
  type BlocklistKind,
  normalizeBlocklistValue,
} from '../domain/blocklist';
import { type BusinessStatus } from '../domain/business';
import { type WebhookLog } from '../domain/operations';
import { type RiskSignal } from '../domain/risk-signal';
import { type VerificationStatus } from '../domain/verification';
import {
  type InMemoryPlatformAdminDatabase,
  type StoredBusiness,
  type StoredOutboxEvent,
  type StoredUser,
  type StoredVerification,
} from './in-memory/database';

export interface SeedBusinessInput {
  readonly id?: string | undefined;
  readonly slug: string;
  readonly displayName?: string | undefined;
  readonly status?: BusinessStatus | undefined;
  readonly planCode?: string | undefined;
  readonly businessType?: string | undefined;
  readonly gstin?: string | null | undefined;
  readonly ownerUserId?: string | undefined;
  readonly verifiedAt?: Date | null | undefined;
  readonly createdAt?: Date | undefined;
  readonly branchCount?: number | undefined;
}

/**
 * Seeds the in-memory tables the way other modules would have filled them (organizations,
 * members, verification requests, outbox rows, payment webhooks). Tests, demos and other modules'
 * tests use it; production code never does.
 */
export class PlatformAdminTestKit {
  constructor(private readonly db: InMemoryPlatformAdminDatabase) {}

  user(
    input: { readonly id?: string; readonly displayName?: string; readonly email?: string } = {},
  ): StoredUser {
    const id = asId<'UserId'>(input.id ?? this.db.deps.ids.next());
    const user: StoredUser = {
      id,
      displayName: input.displayName ?? null,
      email: input.email ?? null,
    };
    this.db.users.set(id, user);
    return user;
  }

  admin(userId?: string): UserId {
    const user =
      this.db.users.get(userId ?? '') ?? this.user(userId === undefined ? {} : { id: userId });
    this.db.admins.set(user.id, { grantedBy: null, grantedAt: this.db.now });
    return user.id;
  }

  business(input: SeedBusinessInput): StoredBusiness {
    const now = input.createdAt ?? this.db.now;
    const owner =
      this.db.users.get(input.ownerUserId ?? '') ??
      this.user(
        input.ownerUserId === undefined
          ? { displayName: `${input.slug} owner` }
          : { id: input.ownerUserId },
      );
    const business: StoredBusiness = {
      id: asId<'OrganizationId'>(input.id ?? this.db.deps.ids.next()),
      slug: input.slug,
      displayName: input.displayName ?? input.slug,
      legalName: `${input.displayName ?? input.slug} Pvt Ltd`,
      status: input.status ?? 'active',
      planCode: input.planCode ?? 'starter',
      businessType: input.businessType ?? 'retail',
      categoryKeys: ['retail'],
      gstin: input.gstin ?? null,
      verifiedAt: input.verifiedAt ?? null,
      ownerUserId: owner.id,
      ownerName: owner.displayName,
      ownerEmail: owner.email,
      ownerPhone: null,
      memberCount: 0,
      createdAt: now,
      updatedAt: now,
      branchCount: input.branchCount ?? 1,
      closureRequestedAt: null,
    };
    this.db.businesses.set(business.id, business);
    this.member(business.id, owner.id);
    return business;
  }

  member(
    organizationId: OrganizationId,
    userId: UserId,
    status: 'invited' | 'active' | 'suspended' = 'active',
  ): void {
    const existing = this.db.members.find(
      (m) => m.organizationId === organizationId && m.userId === userId,
    );
    if (existing !== undefined) existing.status = status;
    else this.db.members.push({ organizationId, userId, status });
  }

  verification(input: {
    readonly organizationId: OrganizationId;
    readonly documentFileIds?: readonly string[];
    readonly status?: VerificationStatus;
    readonly createdAt?: Date;
  }): StoredVerification {
    const v: StoredVerification = {
      id: this.db.deps.ids.next(),
      organizationId: input.organizationId,
      status: input.status ?? 'pending',
      documentFileIds: input.documentFileIds ?? [this.db.deps.ids.next()],
      notes: null,
      requestedBy: this.db.businesses.get(input.organizationId)?.ownerUserId ?? null,
      decidedBy: null,
      decidedAt: null,
      reason: null,
      createdAt: input.createdAt ?? this.db.now,
    };
    this.db.verifications.set(v.id, v);
    return v;
  }

  /** A blocklist entry as an admin would have added it (already normalised). */
  block(kind: BlocklistKind, raw: string, expiresAt: Date | null = null): BlocklistEntry {
    const entry: BlocklistEntry = {
      id: this.db.deps.ids.next(),
      kind,
      value: normalizeBlocklistValue(kind, raw) ?? raw,
      reason: 'seeded block',
      addedBy: null,
      expiresAt,
      riskSignalId: null,
      createdAt: this.db.now,
    };
    this.db.blocklist.set(entry.id, entry);
    return entry;
  }

  riskSignal(overrides: Partial<RiskSignal> = {}): RiskSignal {
    const signal: RiskSignal = {
      id: this.db.deps.ids.next(),
      organizationId: null,
      kind: 'claim',
      subjectType: 'claim',
      subjectId: this.db.deps.ids.next(),
      customerId: null,
      score: 70,
      details: {},
      source: 'rewards',
      dedupeKey: null,
      status: 'open',
      resolutionNote: null,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: this.db.now,
      ...overrides,
    };
    this.db.riskSignals.set(signal.id, signal);
    return signal;
  }

  outboxEvent(input: Partial<StoredOutboxEvent> & { readonly name: string }): StoredOutboxEvent {
    const now = this.db.now;
    const event: StoredOutboxEvent = {
      id: input.id ?? this.db.deps.ids.next(),
      name: input.name,
      version: input.version ?? 1,
      organizationId: input.organizationId ?? null,
      occurredAt: input.occurredAt ?? now,
      attempts: input.attempts ?? 0,
      lastError: input.lastError ?? null,
      dispatchedAt: input.dispatchedAt ?? null,
      createdAt: input.createdAt ?? now,
    };
    this.db.outbox.set(event.id, event);
    return event;
  }

  webhookLog(input: Partial<WebhookLog> = {}): WebhookLog {
    const log: WebhookLog = {
      id: input.id ?? this.db.deps.ids.next(),
      provider: input.provider ?? 'razorpay',
      providerEventId: input.providerEventId ?? null,
      eventType: input.eventType ?? 'payment.captured',
      signatureValid: input.signatureValid ?? true,
      receivedAt: input.receivedAt ?? this.db.now,
      processedAt: input.processedAt ?? null,
      processingError: input.processingError ?? null,
      payload: input.payload ?? {},
    };
    this.db.webhookLogs.push(log);
    return log;
  }
}
