import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type PermissionCatalog, type RoleRepository } from '../../domain/ports';
import { Role, SYSTEM_ROLE_KEYS } from '../../domain/role';

export interface RoleRepositoryFixture {
  readonly roles: RoleRepository;
  readonly permissions: PermissionCatalog;
  readonly organizationId: OrganizationId;
  nextId(): string;
  now(): Date;
}

export const roleRepositoryContract: ContractSuite<RoleRepositoryFixture> = (factory) => {
  it('lists the system roles and exposes the permission catalog', async () => {
    const f = await factory();
    const list = await f.roles.list(f.organizationId);
    expect(
      list.ok &&
        list.value
          .filter((r) => r.isSystem)
          .map((r) => r.key)
          .sort(),
    ).toEqual([...SYSTEM_ROLE_KEYS].sort());
    const owner = await f.roles.findByKey(f.organizationId, 'owner');
    expect(owner.ok && owner.value?.permissionSet).toBe('*');
    const keys = await f.permissions.keys();
    expect(keys.ok && keys.value.has('invoice.issue')).toBe(true);
    expect(keys.ok && keys.value.has('*')).toBe(false);
  });

  it('creates, updates and deletes custom roles with uniqueness and concurrency checks', async () => {
    const f = await factory();
    const keys = await f.permissions.keys();
    if (!keys.ok) throw new Error('setup');
    const role = Role.createCustom(
      {
        id: f.nextId(),
        organizationId: f.organizationId,
        key: 'floor_lead',
        name: 'Floor lead',
        permissions: ['invoice.view', 'pos.use'],
        now: f.now(),
      },
      keys.value,
    );
    if (!role.ok) throw new Error('setup');
    const created = await f.roles.create(role.value);
    expect(created.ok && created.value.props.permissions).toEqual(['invoice.view', 'pos.use']);
    const dup = Role.createCustom(
      {
        id: f.nextId(),
        organizationId: f.organizationId,
        key: 'floor_lead',
        name: 'Dup',
        permissions: ['pos.use'],
        now: f.now(),
      },
      keys.value,
    );
    if (!dup.ok) throw new Error('setup');
    const duplicate = await f.roles.create(dup.value);
    expect(!duplicate.ok && duplicate.error.code).toBe('ORG_ROLE_KEY_TAKEN');

    const stale = role.value;
    expect(role.value.update({ name: 'Floor lead 2' }, keys.value).ok).toBe(true);
    const saved = await f.roles.save(role.value);
    expect(saved.ok && saved.value.props.name).toBe('Floor lead 2');
    const conflict = await f.roles.save(stale);
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');

    const list = await f.roles.list(f.organizationId);
    expect(list.ok && list.value.some((r) => r.key === 'floor_lead')).toBe(true);
    expect(await f.roles.delete(f.organizationId, role.value.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await f.roles.findById(role.value.id)).toEqual({ ok: true, value: null });
  });

  it('never deletes system roles', async () => {
    const f = await factory();
    const viewer = await f.roles.findByKey(f.organizationId, 'viewer');
    if (!viewer.ok || viewer.value === null) throw new Error('setup');
    const deleted = await f.roles.delete(f.organizationId, viewer.value.id);
    expect(deleted.ok).toBe(false);
  });
};
