import {
  Email,
  Phone,
  err,
  ok,
  type BranchId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { OrganizationErrors } from './errors';
import { EventCollector, pendingEvent, type PendingEvent } from './pending-event';
import { defineStateMachine } from './state-machine';

export const INVITE_STATUSES = ['pending', 'accepted', 'expired', 'revoked'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];
export type InviteEvent = 'accept' | 'expire' | 'revoke';
export const INVITE_VALIDITY_DAYS = 7;

export const inviteStatusMachine = defineStateMachine<InviteStatus, InviteEvent>({
  pending: { accept: 'accepted', expire: 'expired', revoke: 'revoked' },
  accepted: {},
  expired: {},
  revoked: {},
});

export interface InviteProps {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly email: string | null;
  readonly phone: string | null;
  readonly roleId: string;
  readonly branchIds: readonly BranchId[] | null;
  readonly token: string;
  readonly status: InviteStatus;
  readonly expiresAt: Date;
  readonly invitedBy: UserId | null;
  readonly acceptedUserId: UserId | null;
  readonly acceptedAt: Date | null;
  readonly createdAt: Date;
}

export interface NewInvite {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly email?: string | null | undefined;
  readonly phone?: string | null | undefined;
  readonly roleId: string;
  readonly roleKey: string;
  readonly branchIds: readonly BranchId[] | null;
  readonly token: string;
  readonly invitedBy: UserId;
  readonly now: Date;
  readonly validityDays?: number;
}

/** What the accepting user is known by; the invite must match at least one of them. */
export interface UserContact {
  readonly email: string | null;
  readonly phone: string | null;
}

/** An invitation to join an organization by email or phone. Records `MemberInvited` on creation. */
export class Invite {
  private readonly events = new EventCollector();

  private constructor(private state: InviteProps) {}

  static create(input: NewInvite): Result<Invite, DomainError> {
    const email = input.email ? Email.create(input.email) : ok(null);
    if (!email.ok) return email;
    const phone = input.phone ? Phone.create(input.phone) : ok(null);
    if (!phone.ok) return phone;
    if (email.value === null && phone.value === null) {
      return err(OrganizationErrors.InviteContactRequired());
    }
    const days = input.validityDays ?? INVITE_VALIDITY_DAYS;
    const expiresAt = new Date(input.now.getTime() + days * 86_400_000);
    const invite = new Invite({
      id: input.id,
      organizationId: input.organizationId,
      email: email.value?.value ?? null,
      phone: phone.value?.e164 ?? null,
      roleId: input.roleId,
      branchIds: input.branchIds,
      token: input.token,
      status: 'pending',
      expiresAt,
      invitedBy: input.invitedBy,
      acceptedUserId: null,
      acceptedAt: null,
      createdAt: input.now,
    });
    invite.events.record(
      pendingEvent('MemberInvited', {
        organizationId: input.organizationId,
        inviteId: input.id,
        email: invite.state.email,
        phone: invite.state.phone,
        roleKey: input.roleKey,
        branchIds: input.branchIds === null ? null : [...input.branchIds],
        invitedBy: input.invitedBy,
        expiresAt: expiresAt.toISOString(),
        token: input.token,
      }),
    );
    return ok(invite);
  }

  static rehydrate(props: InviteProps): Invite {
    return new Invite(props);
  }

  get props(): InviteProps {
    return this.state;
  }

  get id(): string {
    return this.state.id;
  }

  get status(): InviteStatus {
    return this.state.status;
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  isExpired(now: Date): boolean {
    return this.state.expiresAt.getTime() < now.getTime();
  }

  /** Does the invite address this contact? Email comparison is case-insensitive. */
  isAddressedTo(contact: UserContact): boolean {
    const emailMatches =
      this.state.email !== null &&
      contact.email !== null &&
      this.state.email.toLowerCase() === contact.email.trim().toLowerCase();
    const phoneMatches = this.state.phone !== null && this.state.phone === contact.phone;
    return emailMatches || phoneMatches;
  }

  accept(userId: UserId, contact: UserContact, now: Date): Result<void, DomainError> {
    if (this.state.status !== 'pending' || this.isExpired(now)) {
      return err(OrganizationErrors.InviteInvalid({ status: this.state.status }));
    }
    if (!this.isAddressedTo(contact)) return err(OrganizationErrors.InviteNotForUser());
    const next = inviteStatusMachine.transition(this.state.status, 'accept');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value, acceptedUserId: userId, acceptedAt: now };
    return ok();
  }

  revoke(): Result<void, DomainError> {
    const next = inviteStatusMachine.transition(this.state.status, 'revoke');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value };
    return ok();
  }

  expire(): Result<void, DomainError> {
    const next = inviteStatusMachine.transition(this.state.status, 'expire');
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value };
    return ok();
  }
}
