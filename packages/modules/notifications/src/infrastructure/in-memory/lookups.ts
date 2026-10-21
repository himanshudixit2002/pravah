import {
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { DEFAULT_LOCALE } from '../../domain/locale';
import {
  type CustomerUserLookup,
  type DrawParticipantLookup,
  type FollowerLookup,
  type OrganizationLookup,
  type OrganizationMemberLookup,
  type OrganizationSummary,
  type SegmentAudienceLookup,
  type UserContact,
  type UserContactLookup,
} from '../../domain/ports';

export interface InMemoryMember {
  readonly userId: UserId;
  /** `['*']` for owners. */
  readonly permissions: readonly string[];
}

/** Members per organization; mirrors `organization_members` joined to `roles.permissions`. */
export class InMemoryOrganizationMemberLookup implements OrganizationMemberLookup {
  readonly members = new Map<OrganizationId, InMemoryMember[]>();

  add(organizationId: OrganizationId, member: InMemoryMember): void {
    this.members.set(organizationId, [...(this.members.get(organizationId) ?? []), member]);
  }

  findUserIdsWithPermission(
    organizationId: OrganizationId,
    permission: string,
  ): AsyncResult<readonly UserId[]> {
    const members = this.members.get(organizationId) ?? [];
    return Promise.resolve(
      ok(
        members
          .filter((m) => m.permissions.includes('*') || m.permissions.includes(permission))
          .map((m) => m.userId),
      ),
    );
  }
}

export class InMemoryFollowerLookup implements FollowerLookup {
  readonly followers = new Map<OrganizationId, UserId[]>();

  follow(organizationId: OrganizationId, userId: UserId): void {
    const list = this.followers.get(organizationId) ?? [];
    if (!list.includes(userId)) this.followers.set(organizationId, [...list, userId]);
  }

  findFollowerUserIds(organizationId: OrganizationId): AsyncResult<readonly UserId[]> {
    return Promise.resolve(ok(this.followers.get(organizationId) ?? []));
  }
}

export class InMemorySegmentAudienceLookup implements SegmentAudienceLookup {
  readonly segments = new Map<string, UserId[]>();

  set(organizationId: OrganizationId, segmentId: string, userIds: readonly UserId[]): void {
    this.segments.set(`${organizationId}:${segmentId}`, [...userIds]);
  }

  findSegmentUserIds(
    organizationId: OrganizationId,
    segmentId: string,
  ): AsyncResult<readonly UserId[]> {
    return Promise.resolve(ok(this.segments.get(`${organizationId}:${segmentId}`) ?? []));
  }
}

export class InMemoryCustomerUserLookup implements CustomerUserLookup {
  readonly links = new Map<CustomerId, UserId>();

  link(customerId: CustomerId, userId: UserId): void {
    this.links.set(customerId, userId);
  }

  findUserIds(customerIds: readonly CustomerId[]): AsyncResult<ReadonlyMap<CustomerId, UserId>> {
    const out = new Map<CustomerId, UserId>();
    for (const id of customerIds) {
      const user = this.links.get(id);
      if (user) out.set(id, user);
    }
    return Promise.resolve(ok(out));
  }
}

export class InMemoryDrawParticipantLookup implements DrawParticipantLookup {
  readonly participants = new Map<string, UserId[]>();

  add(drawId: string, userId: UserId): void {
    const list = this.participants.get(drawId) ?? [];
    if (!list.includes(userId)) this.participants.set(drawId, [...list, userId]);
  }

  findParticipantUserIds(drawId: string): AsyncResult<readonly UserId[]> {
    return Promise.resolve(ok(this.participants.get(drawId) ?? []));
  }
}

export class InMemoryUserContactLookup implements UserContactLookup {
  readonly contacts = new Map<UserId, UserContact>();

  set(contact: Partial<UserContact> & { userId: UserId }): void {
    this.contacts.set(contact.userId, {
      userId: contact.userId,
      email: contact.email ?? null,
      phone: contact.phone ?? null,
      locale: contact.locale ?? DEFAULT_LOCALE,
      timezone: contact.timezone ?? null,
    });
  }

  findContacts(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, UserContact>> {
    const out = new Map<UserId, UserContact>();
    for (const id of userIds) {
      const contact = this.contacts.get(id);
      if (contact) out.set(id, contact);
    }
    return Promise.resolve(ok(out));
  }

  findUserIdByContact(contact: {
    readonly email: string | null;
    readonly phone: string | null;
  }): AsyncResult<UserId | null> {
    const email = contact.email?.trim().toLowerCase() ?? null;
    const phone = contact.phone?.trim() ?? null;
    for (const c of this.contacts.values()) {
      if ((email && c.email?.toLowerCase() === email) || (phone && c.phone === phone)) {
        return Promise.resolve(ok(c.userId));
      }
    }
    return Promise.resolve(ok(null));
  }
}

export class InMemoryOrganizationLookup implements OrganizationLookup {
  readonly organizations = new Map<OrganizationId, OrganizationSummary>();

  set(summary: OrganizationSummary): void {
    this.organizations.set(summary.id, summary);
  }

  findSummaries(
    ids: readonly OrganizationId[],
  ): AsyncResult<ReadonlyMap<OrganizationId, OrganizationSummary>> {
    const out = new Map<OrganizationId, OrganizationSummary>();
    for (const id of ids) {
      const found = this.organizations.get(id);
      if (found) out.set(id, found);
    }
    return Promise.resolve(ok(out));
  }
}
