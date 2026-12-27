import { type MemberDto, type RoleDto } from '@pravah/organizations';
import { describe, expect, it } from 'vitest';
import { assignableRoles, toMemberRows } from './members-view';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const role = (id: number, key: string, isSystem = true): RoleDto => ({
  id: uuid(id),
  organizationId: isSystem ? null : ORG,
  key,
  name: key[0]?.toUpperCase() + key.slice(1),
  description: null,
  isSystem,
  permissions: [],
  version: 1,
});

const member = (n: number, roleId: number, overrides: Partial<MemberDto> = {}): MemberDto => ({
  id: uuid(100 + n),
  organizationId: ORG,
  userId: uuid(200 + n),
  roleId: uuid(roleId),
  roleKey: 'cashier',
  roleName: 'Cashier',
  branchIds: null,
  status: 'active',
  title: null,
  joinedAt: `2026-0${n}-01T00:00:00.000Z`,
  version: 1,
  ...overrides,
});

const ROLES = [role(1, 'owner'), role(2, 'cashier'), role(3, 'billing_desk', false)];

describe('toMemberRows', () => {
  it('puts the owner first, then active, invited and suspended members by join date', () => {
    const rows = toMemberRows(
      [
        member(3, 2, { status: 'suspended' }),
        member(2, 2),
        member(4, 2, { status: 'invited' }),
        member(1, 1, { roleKey: 'owner', roleName: 'Owner', joinedAt: '2026-09-01T00:00:00.000Z' }),
      ],
      { roles: ROLES, branches: [], currentUserId: uuid(202), ownerUserId: uuid(201) },
    );
    expect(rows.map((row) => row.id)).toEqual([uuid(101), uuid(102), uuid(104), uuid(103)]);
    expect(rows[0]).toMatchObject({ isOwnerOfRecord: true, isSystemRole: true, roleName: 'Owner' });
    expect(rows[1]).toMatchObject({ isYou: true, reference: '00000000' });
  });

  it('names the branches a member is limited to and keeps custom role names', () => {
    const [row] = toMemberRows(
      [member(1, 3, { branchIds: [uuid(900), uuid(901)], roleKey: 'billing_desk' })],
      {
        roles: ROLES,
        branches: [{ id: uuid(900), name: 'Koramangala' }],
        currentUserId: null,
        ownerUserId: uuid(999),
      },
    );
    expect(row?.branchNames).toEqual(['Koramangala', '00000000']);
    expect(row).toMatchObject({ roleName: 'Billing_desk', isSystemRole: false, isYou: false });
  });
});

describe('assignableRoles', () => {
  it('offers the owner role to owners only', () => {
    expect(assignableRoles(ROLES, false).map((r) => r.key)).toEqual(['cashier', 'billing_desk']);
    expect(assignableRoles(ROLES, true).map((r) => r.key)).toEqual([
      'owner',
      'cashier',
      'billing_desk',
    ]);
  });
});
