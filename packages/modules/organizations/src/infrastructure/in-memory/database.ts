import { type Clock, type IdGenerator, type UserId } from '@pravah/kernel';
import { type BranchProps } from '../../domain/branch';
import { type ClosureRequestProps } from '../../domain/closure-request';
import { type InviteProps, type UserContact } from '../../domain/invite';
import { type MembershipProps } from '../../domain/membership';
import { type OrganizationProps } from '../../domain/organization';
import { type PermissionDefinition, type RoleProps } from '../../domain/role';
import { type SettingsSections } from '../../domain/settings';
import { type VerificationRequestProps } from '../../domain/verification-request';
import { PERMISSION_CATALOG, SYSTEM_ROLE_SEEDS } from './seed-data';

export interface SettingsRow {
  readonly organizationId: string;
  readonly sections: SettingsSections;
  readonly sampleDataLoadedAt: Date | null;
  readonly version: number;
}

export interface OnboardingStepRow {
  readonly key: string;
  readonly completedAt: Date | null;
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * One shared store for all in-memory repositories, mirroring the tables. Sharing it lets the
 * adapters reproduce the cross-table effects of the SQL functions (write-through of settings to
 * the organization row, closure completing the organization, onboarding activating it).
 */
export class InMemoryOrganizationsDatabase {
  readonly organizations = new Map<string, OrganizationProps>();
  readonly branches = new Map<string, BranchProps>();
  readonly roles = new Map<string, RoleProps>();
  readonly memberships = new Map<string, MembershipProps>();
  readonly invites = new Map<string, InviteProps>();
  readonly settings = new Map<string, SettingsRow>();
  readonly onboarding = new Map<string, OnboardingStepRow[]>();
  readonly verifications = new Map<string, VerificationRequestProps>();
  readonly closures = new Map<string, ClosureRequestProps>();
  /** Stand-in for `auth.users`: what `accept_invite` compares the invite against. */
  readonly users = new Map<string, UserContact>();
  readonly permissions: readonly PermissionDefinition[] = PERMISSION_CATALOG;

  constructor(
    readonly ids: IdGenerator,
    readonly clock: Clock,
  ) {
    const now = clock.now();
    for (const seed of SYSTEM_ROLE_SEEDS) {
      this.roles.set(seed.id, {
        id: seed.id,
        organizationId: null,
        key: seed.key,
        name: seed.name,
        description: seed.description,
        isSystem: true,
        permissions: seed.permissions,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  systemRole(key: string): RoleProps {
    const role = [...this.roles.values()].find((r) => r.isSystem && r.key === key);
    if (!role) throw new Error(`System role missing: ${key}`);
    return role;
  }

  /** Test helper: registers the contact details an invite will be matched against. */
  registerUser(userId: UserId, contact: UserContact): void {
    this.users.set(userId, contact);
  }

  activeOwnerCount(organizationId: string): number {
    const ownerRoleId = this.systemRole('owner').id;
    return [...this.memberships.values()].filter(
      (m) =>
        m.organizationId === organizationId && m.status === 'active' && m.roleId === ownerRoleId,
    ).length;
  }
}
