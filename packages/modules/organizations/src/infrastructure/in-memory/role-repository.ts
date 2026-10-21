import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type PermissionCatalog, type RoleRepository } from '../../domain/ports';
import { Role, type PermissionDefinition } from '../../domain/role';
import { type InMemoryOrganizationsDatabase } from './database';

export class InMemoryRoleRepository implements RoleRepository {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  findById(id: string): AsyncResult<Role | null> {
    const row = this.db.roles.get(id);
    return Promise.resolve(ok(row ? Role.rehydrate(row) : null));
  }

  findByKey(organizationId: OrganizationId, key: string): AsyncResult<Role | null> {
    const row = [...this.db.roles.values()].find(
      (r) => r.key === key && (r.organizationId === null || r.organizationId === organizationId),
    );
    return Promise.resolve(ok(row ? Role.rehydrate(row) : null));
  }

  list(organizationId: OrganizationId): AsyncResult<readonly Role[]> {
    const rows = [...this.db.roles.values()]
      .filter((r) => r.organizationId === null || r.organizationId === organizationId)
      .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.key.localeCompare(b.key));
    return Promise.resolve(ok(rows.map((r) => Role.rehydrate(r))));
  }

  create(role: Role): AsyncResult<Role> {
    const p = role.props;
    const taken = [...this.db.roles.values()].some(
      (r) =>
        r.key === p.key && (r.organizationId === null || r.organizationId === p.organizationId),
    );
    if (taken) return Promise.resolve(err(OrganizationErrors.RoleKeyTaken({ key: p.key })));
    this.db.roles.set(p.id, p);
    return Promise.resolve(ok(Role.rehydrate(p)));
  }

  save(role: Role): AsyncResult<Role> {
    const current = this.db.roles.get(role.id);
    if (!current) return Promise.resolve(err(OrganizationErrors.RoleNotFound({ roleId: role.id })));
    if (current.isSystem)
      return Promise.resolve(err(OrganizationErrors.SystemRoleImmutable({ key: current.key })));
    if (current.version !== role.props.version) {
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'role', actual: current.version })),
      );
    }
    const next = { ...role.props, version: current.version + 1, updatedAt: this.db.clock.now() };
    this.db.roles.set(role.id, next);
    return Promise.resolve(ok(Role.rehydrate(next)));
  }

  delete(organizationId: OrganizationId, roleId: string): AsyncResult<void> {
    const current = this.db.roles.get(roleId);
    if (current?.organizationId !== organizationId) {
      return Promise.resolve(err(OrganizationErrors.RoleNotFound({ roleId })));
    }
    if (current.isSystem)
      return Promise.resolve(err(OrganizationErrors.SystemRoleImmutable({ key: current.key })));
    const inUse =
      [...this.db.memberships.values()].some((m) => m.roleId === roleId) ||
      [...this.db.invites.values()].some((i) => i.roleId === roleId && i.status === 'pending');
    if (inUse) return Promise.resolve(err(OrganizationErrors.RoleInUse({ roleId })));
    this.db.roles.delete(roleId);
    return Promise.resolve(ok());
  }
}

export class InMemoryPermissionCatalog implements PermissionCatalog {
  constructor(private readonly db: InMemoryOrganizationsDatabase) {}

  list(): AsyncResult<readonly PermissionDefinition[]> {
    return Promise.resolve(ok(this.db.permissions));
  }

  keys(): AsyncResult<ReadonlySet<string>> {
    return Promise.resolve(ok(new Set(this.db.permissions.map((p) => p.key))));
  }
}
