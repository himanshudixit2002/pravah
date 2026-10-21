import {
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

export const MEMBERSHIP_STATUSES = ['invited', 'active', 'suspended'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];
export type MembershipEvent = 'activate' | 'suspend' | 'reactivate';

export const membershipStatusMachine = defineStateMachine<MembershipStatus, MembershipEvent>({
  invited: { activate: 'active' },
  active: { suspend: 'suspended' },
  suspended: { reactivate: 'active' },
});

export interface MembershipProps {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly roleId: string;
  /** `null` means every branch. */
  readonly branchIds: readonly BranchId[] | null;
  readonly status: MembershipStatus;
  readonly title: string | null;
  readonly joinedAt: Date;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewMembership {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly roleId: string;
  readonly roleKey: string;
  readonly branchIds: readonly BranchId[] | null;
  readonly title?: string | null | undefined;
  readonly now: Date;
}

/**
 * A person's seat in an organization. The owner of record (`organizations.owner_user_id`) can never
 * be removed and the last member holding the owner role can neither be demoted nor removed.
 */
export class Membership {
  private readonly events = new EventCollector();

  private constructor(private state: MembershipProps) {}

  /** An active membership created from an accepted invite; records `MemberJoined`. */
  static join(input: NewMembership): Membership {
    const membership = new Membership({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      roleId: input.roleId,
      branchIds: input.branchIds,
      status: 'active',
      title: input.title ?? null,
      joinedAt: input.now,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    });
    membership.events.record(
      pendingEvent('MemberJoined', {
        organizationId: input.organizationId,
        userId: input.userId,
        roleKey: input.roleKey,
        branchIds: [...(input.branchIds ?? [])],
      }),
    );
    return membership;
  }

  /** An existing seat accepting a fresh invite: role and scope follow the invite, status becomes active. */
  rejoin(input: { roleId: string; roleKey: string; branchIds: readonly BranchId[] | null }): void {
    this.state = {
      ...this.state,
      roleId: input.roleId,
      branchIds: input.branchIds,
      status: 'active',
    };
    this.events.record(
      pendingEvent('MemberJoined', {
        organizationId: this.state.organizationId,
        userId: this.state.userId,
        roleKey: input.roleKey,
        branchIds: [...(input.branchIds ?? [])],
      }),
    );
  }

  static rehydrate(props: MembershipProps): Membership {
    return new Membership(props);
  }

  get props(): MembershipProps {
    return this.state;
  }

  get id(): string {
    return this.state.id;
  }

  get userId(): UserId {
    return this.state.userId;
  }

  get roleId(): string {
    return this.state.roleId;
  }

  get status(): MembershipStatus {
    return this.state.status;
  }

  get isActive(): boolean {
    return this.state.status === 'active';
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  changeRole(roleId: string): void {
    this.state = { ...this.state, roleId };
  }

  setBranches(branchIds: readonly BranchId[] | null): void {
    this.state = { ...this.state, branchIds: branchIds === null ? null : [...new Set(branchIds)] };
  }

  setTitle(title: string | null): void {
    this.state = { ...this.state, title };
  }

  suspend(): Result<void, DomainError> {
    return this.move('suspend');
  }

  reactivate(): Result<void, DomainError> {
    return this.move('reactivate');
  }

  activate(): Result<void, DomainError> {
    return this.move('activate');
  }

  /** Records `MemberRemoved`; the repository deletes the row. */
  remove(): void {
    this.events.record(
      pendingEvent('MemberRemoved', {
        organizationId: this.state.organizationId,
        userId: this.state.userId,
      }),
    );
  }

  private move(event: MembershipEvent): Result<void, DomainError> {
    const next = membershipStatusMachine.transition(this.state.status, event);
    if (!next.ok) return next;
    this.state = { ...this.state, status: next.value };
    return ok();
  }
}

/** The last-owner rule, shared by role changes and removals. */
export function guardOwnerChange(input: {
  readonly membership: Membership;
  readonly holdsOwnerRole: boolean;
  readonly activeOwnerCount: number;
  readonly organizationOwnerUserId: UserId;
  readonly action: 'demote' | 'remove' | 'suspend';
}): Result<void, DomainError> {
  if (input.action !== 'demote' && input.membership.userId === input.organizationOwnerUserId) {
    return err(OrganizationErrors.OwnerCannotBeRemoved());
  }
  if (input.holdsOwnerRole && input.membership.isActive && input.activeOwnerCount <= 1) {
    return err(OrganizationErrors.LastOwnerRequired({ action: input.action }));
  }
  return ok();
}
