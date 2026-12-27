import { describe, expect, it } from 'vitest';
import {
  canGrant,
  groupPermissions,
  groupState,
  roleKeyFromName,
  toggleGroup,
  togglePermission,
  toPermissionList,
} from './permission-groups';

const catalog = [
  { key: 'invoice.void', groupKey: 'sales', description: 'Void invoices' },
  { key: 'team.view', groupKey: 'team', description: 'See team' },
  { key: 'invoice.create', groupKey: 'sales', description: 'Create invoices' },
  { key: 'custom.thing', groupKey: 'zeta', description: 'Unknown area' },
  { key: 'organization.manage', groupKey: 'organization', description: 'Edit company' },
];

const groups = groupPermissions(
  catalog,
  (entry) => entry.description,
  (key) => key.toUpperCase(),
);
const sales = groups.find((group) => group.key === 'sales');
if (!sales) throw new Error('sales group missing');

describe('groupPermissions', () => {
  it('orders areas like the sidebar, unknown areas last, permissions by label', () => {
    expect(groups.map((group) => group.key)).toEqual(['organization', 'team', 'sales', 'zeta']);
    expect(sales.label).toBe('SALES');
    expect(sales.permissions.map((permission) => permission.key)).toEqual([
      'invoice.create',
      'invoice.void',
    ]);
  });
});

describe('selection rules', () => {
  it('reports none, some and all for a group', () => {
    expect(groupState(sales, new Set())).toBe('none');
    expect(groupState(sales, new Set(['invoice.create']))).toBe('some');
    expect(groupState(sales, new Set(['invoice.create', 'invoice.void']))).toBe('all');
  });

  it('turns a whole group on, then off', () => {
    const on = toggleGroup(new Set(['team.view']), sales, '*');
    expect(toPermissionList(on)).toEqual(['invoice.create', 'invoice.void', 'team.view']);
    const off = toggleGroup(on, sales, '*');
    expect(toPermissionList(off)).toEqual(['team.view']);
  });

  it('never grants what the author does not hold', () => {
    const granted = new Set(['invoice.create']);
    expect(canGrant(granted, 'invoice.void')).toBe(false);
    expect(canGrant('*', 'invoice.void')).toBe(true);
    const on = toggleGroup(new Set(), sales, granted);
    expect(toPermissionList(on)).toEqual(['invoice.create']);
    // Everything grantable is on, so the next toggle clears it (and leaves the rest alone).
    expect(toPermissionList(toggleGroup(new Set(['invoice.create', 'invoice.void']), sales, granted))).toEqual([
      'invoice.void',
    ]);
  });

  it('toggles single permissions', () => {
    expect(toPermissionList(togglePermission(new Set(['a.b']), 'c.d'))).toEqual(['a.b', 'c.d']);
    expect(toPermissionList(togglePermission(new Set(['a.b']), 'a.b'))).toEqual([]);
  });
});

describe('roleKeyFromName', () => {
  it('derives a valid custom key that never collides with a built-in role', () => {
    expect(roleKeyFromName('Store Manager')).toBe('store_manager');
    expect(roleKeyFromName('  Delivery   Staff! ')).toBe('delivery_staff');
    expect(roleKeyFromName('Manager')).toBe('manager_custom');
    expect(roleKeyFromName('2nd shift')).toBe('nd_shift');
    expect(roleKeyFromName('x')).toBe('role_x');
    expect(roleKeyFromName('a'.repeat(60))).toHaveLength(40);
    expect(roleKeyFromName('Café Staff')).toBe('cafe_staff');
  });
});
