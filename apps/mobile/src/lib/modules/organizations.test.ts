import { asId } from '@pravah/kernel';
import { toMembershipSnapshot } from './organizations';

const ORG = asId<'OrganizationId'>('22222222-2222-4222-8222-222222222222');
const BRANCH = '33333333-3333-4333-8333-333333333333';

describe('toMembershipSnapshot', () => {
  it('turns an owner wildcard into the list form buildActorContext reads', () => {
    expect(
      toMembershipSnapshot(ORG, {
        membershipId: '44444444-4444-4444-8444-444444444444',
        roleKey: 'owner',
        permissions: '*',
        branchIds: null,
        status: 'active',
      }),
    ).toEqual({
      organizationId: ORG,
      roleKey: 'owner',
      permissions: ['*'],
      branchIds: null,
      status: 'active',
    });
  });

  it('keeps explicit permissions, branch scope and status', () => {
    expect(
      toMembershipSnapshot(ORG, {
        membershipId: '44444444-4444-4444-8444-444444444444',
        roleKey: 'cashier',
        permissions: ['invoice.create'],
        branchIds: [BRANCH],
        status: 'suspended',
      }),
    ).toEqual({
      organizationId: ORG,
      roleKey: 'cashier',
      permissions: ['invoice.create'],
      branchIds: [BRANCH],
      status: 'suspended',
    });
  });
});
