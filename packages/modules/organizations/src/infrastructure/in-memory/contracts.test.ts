import { describeContract } from '@pravah/testing';
import { Membership } from '../../domain/membership';
import { inviteRepositoryContract } from '../__contracts__/invite-repository.contract';
import { membershipRepositoryContract } from '../__contracts__/membership-repository.contract';
import { organizationRepositoryContract } from '../__contracts__/organization-repository.contract';
import { roleRepositoryContract } from '../__contracts__/role-repository.contract';
import { settingsRepositoryContract } from '../__contracts__/settings-repository.contract';
import { createOrganizationsTestKit } from '../test-kit';

describeContract(
  'OrganizationRepository',
  () => {
    const kit = createOrganizationsTestKit();
    return { repository: kit.deps.organizations, ownerUserId: kit.newUser() };
  },
  organizationRepositoryContract,
  'in-memory',
);

describeContract(
  'MembershipRepository',
  async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization();
    const owner = kit.db.memberships.get(org.ownerMembershipId);
    if (!owner) throw new Error('setup');
    return {
      memberships: kit.deps.memberships,
      roles: kit.deps.roles,
      organizationId: org.organizationId,
      ownerMembership: Membership.rehydrate(owner),
      addMember: (roleKey: string) => Promise.resolve(kit.addMember(org.organizationId, roleKey)),
    };
  },
  membershipRepositoryContract,
  'in-memory',
);

describeContract(
  'RoleRepository',
  async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization();
    return {
      roles: kit.deps.roles,
      permissions: kit.deps.permissions,
      organizationId: org.organizationId,
      nextId: () => kit.ids.next(),
      now: () => kit.clock.now(),
    };
  },
  roleRepositoryContract,
  'in-memory',
);

describeContract(
  'SettingsRepository',
  async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization();
    const legacy = await kit.seedOrganization('legacy-shop');
    kit.db.settings.delete(legacy.organizationId);
    return {
      settings: kit.deps.settings,
      organizationId: org.organizationId,
      organizationWithoutSettings: legacy.organizationId,
    };
  },
  settingsRepositoryContract,
  'in-memory',
);

describeContract(
  'InviteRepository',
  async () => {
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization();
    return {
      invites: kit.deps.invites,
      memberships: kit.deps.memberships,
      organizationId: org.organizationId,
      invitedBy: org.ownerUserId,
      cashierRoleId: kit.db.systemRole('cashier').id,
      clock: kit.clock,
      nextId: () => kit.ids.next(),
      createUser: (contact) => Promise.resolve(kit.newUser(contact)),
    };
  },
  inviteRepositoryContract,
  'in-memory',
);
