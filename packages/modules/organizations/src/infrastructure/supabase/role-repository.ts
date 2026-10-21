import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type PermissionCatalog, type RoleRepository } from '../../domain/ports';
import { Role, type PermissionDefinition } from '../../domain/role';
import { many, mapSupabaseError, one, run } from './client';
import { PermissionRowSchema, RoleRowSchema, toRoleProps } from './rows';

const TABLE = 'roles';

/** PostgREST filter: system roles or this organization's. */
const systemOrOrg = (organizationId: OrganizationId) =>
  `organization_id.is.null,organization_id.eq.${organizationId}`;

export class SupabaseRoleRepository implements RoleRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async findById(id: string): AsyncResult<Role | null> {
    const row = await one(
      this.supabase.from(TABLE).select('*').eq('id', id).maybeSingle(),
      RoleRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Role.rehydrate(toRoleProps(row.value)));
  }

  async findByKey(organizationId: OrganizationId, key: string): AsyncResult<Role | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('key', key)
        .or(systemOrOrg(organizationId))
        .limit(1)
        .maybeSingle(),
      RoleRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Role.rehydrate(toRoleProps(row.value)));
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly Role[]> {
    const rows = await many(
      this.supabase
        .from(TABLE)
        .select('*')
        .or(systemOrOrg(organizationId))
        .order('is_system', { ascending: false })
        .order('key'),
      RoleRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Role.rehydrate(toRoleProps(r))));
  }

  async create(role: Role): AsyncResult<Role> {
    const p = role.props;
    const row = await one(
      this.supabase.rpc('org_create_custom_role', {
        p_id: p.id,
        p_org: p.organizationId,
        p_key: p.key,
        p_name: p.name,
        p_description: p.description,
        p_permissions: [...p.permissions],
      }),
      RoleRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_create_custom_role returned no row' }));
    return ok(Role.rehydrate(toRoleProps(row.value)));
  }

  async save(role: Role): AsyncResult<Role> {
    const p = role.props;
    const row = await one(
      this.supabase.rpc('org_update_custom_role', {
        p_org: p.organizationId,
        p_role_id: p.id,
        p_name: p.name,
        p_description: p.description,
        p_permissions: [...p.permissions],
        p_expected_version: p.version,
      }),
      RoleRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_update_custom_role returned no row' }));
    return ok(Role.rehydrate(toRoleProps(row.value)));
  }

  async delete(organizationId: OrganizationId, roleId: string): AsyncResult<void> {
    const { error } = await run(
      this.supabase.rpc('org_delete_custom_role', { p_org: organizationId, p_role_id: roleId }),
    );
    return error ? err(mapSupabaseError(error)) : ok();
  }
}

export class SupabasePermissionCatalog implements PermissionCatalog {
  constructor(private readonly supabase: SupabaseClient) {}

  async list(): AsyncResult<readonly PermissionDefinition[]> {
    const rows = await many(
      this.supabase.from('permissions').select('key, group_key, description').order('key'),
      PermissionRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value.map((r) => ({ key: r.key, groupKey: r.group_key, description: r.description })),
    );
  }

  async keys(): AsyncResult<ReadonlySet<string>> {
    const list = await this.list();
    return list.ok ? ok(new Set(list.value.map((p) => p.key))) : list;
  }
}
