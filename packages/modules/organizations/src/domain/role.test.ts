import { asId, type OrganizationId } from '@pravah/kernel';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  Role,
  SYSTEM_ROLE_KEYS,
  isSystemRoleKey,
  validatePermissionKeys,
  type NewCustomRole,
} from './role';

const ORG = asId<'OrganizationId'>('11111111-1111-4111-8111-111111111111') as OrganizationId;
const OTHER = asId<'OrganizationId'>('99999999-9999-4999-8999-999999999999') as OrganizationId;
const CATALOG = new Set(['invoice.view', 'invoice.issue', 'pos.use', 'team.manage']);
const NOW = new Date('2026-04-01T09:00:00.000Z');

function input(overrides: Partial<NewCustomRole> = {}): NewCustomRole {
  return {
    id: 'r1',
    organizationId: ORG,
    key: 'Floor_Lead',
    name: 'Floor lead',
    permissions: ['pos.use', 'invoice.view', 'pos.use'],
    now: NOW,
    ...overrides,
  };
}

describe('validatePermissionKeys', () => {
  it('dedupes, sorts and rejects unknown keys, wildcards and empty sets', () => {
    expect(validatePermissionKeys(['pos.use', 'invoice.view', 'pos.use'], CATALOG)).toEqual({
      ok: true,
      value: ['invoice.view', 'pos.use'],
    });
    const unknown = validatePermissionKeys(['nope.key'], CATALOG);
    expect(!unknown.ok && unknown.error.code).toBe('ORG_UNKNOWN_PERMISSION');
    expect(validatePermissionKeys(['*'], CATALOG).ok).toBe(false);
    expect(validatePermissionKeys([], CATALOG).ok).toBe(false);
    const many = Array.from({ length: 201 }, (_, i) => `k${i}.x`);
    expect(validatePermissionKeys(many, CATALOG).ok).toBe(false);
  });

  it('property: any non-empty subset of the catalog validates to its sorted unique form', () => {
    const keys = [...CATALOG];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...keys), { minLength: 1, maxLength: 12 }), (subset) => {
        const r = validatePermissionKeys(subset, CATALOG);
        return r.ok && JSON.stringify(r.value) === JSON.stringify([...new Set(subset)].sort());
      }),
    );
  });
});

describe('Role', () => {
  it('creates custom roles with normalized keys', () => {
    const r = Role.createCustom(input(), CATALOG);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.key).toBe('floor_lead');
    expect(r.value.isSystem).toBe(false);
    expect(r.value.isOwner).toBe(false);
    expect(r.value.props.permissions).toEqual(['invoice.view', 'pos.use']);
    expect(r.value.grants('pos.use')).toBe(true);
    expect(r.value.grants('team.manage')).toBe(false);
    expect(r.value.permissionSet).toEqual(new Set(['invoice.view', 'pos.use']));
    expect(r.value.isAssignableTo(ORG)).toBe(true);
    expect(r.value.isAssignableTo(OTHER)).toBe(false);
  });

  it('rejects bad keys, system keys, short names and unknown permissions', () => {
    expect(Role.createCustom(input({ key: '1abc' }), CATALOG).ok).toBe(false);
    expect(Role.createCustom(input({ key: 'a' }), CATALOG).ok).toBe(false);
    const taken = Role.createCustom(input({ key: 'admin' }), CATALOG);
    expect(!taken.ok && taken.error.code).toBe('ORG_ROLE_KEY_TAKEN');
    expect(Role.createCustom(input({ name: 'x' }), CATALOG).ok).toBe(false);
    expect(Role.createCustom(input({ permissions: ['ghost.permission'] }), CATALOG).ok).toBe(false);
    for (const key of SYSTEM_ROLE_KEYS) expect(isSystemRoleKey(key)).toBe(true);
    expect(isSystemRoleKey('floor_lead')).toBe(false);
  });

  it('updates custom roles and never system roles', () => {
    const custom = Role.createCustom(input(), CATALOG);
    if (!custom.ok) throw new Error('setup');
    const patch = { name: 'Lead', description: 'runs the floor', permissions: ['team.manage'] };
    expect(custom.value.update(patch, CATALOG).ok).toBe(true);
    expect(custom.value.props).toMatchObject(patch);
    expect(custom.value.update({ name: 'x' }, CATALOG).ok).toBe(false);
    expect(custom.value.update({ permissions: [] }, CATALOG).ok).toBe(false);
    const owner = Role.rehydrate({
      id: 'o',
      organizationId: null,
      key: 'owner',
      name: 'Owner',
      description: null,
      isSystem: true,
      permissions: ['*'],
      version: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(owner.isOwner).toBe(true);
    expect(owner.permissionSet).toBe('*');
    expect(owner.grants('anything.at.all')).toBe(true);
    expect(owner.isAssignableTo(OTHER)).toBe(true);
    const refused = owner.update({ name: 'Boss' }, CATALOG);
    expect(!refused.ok && refused.error.code).toBe('ORG_SYSTEM_ROLE_IMMUTABLE');
  });
});
