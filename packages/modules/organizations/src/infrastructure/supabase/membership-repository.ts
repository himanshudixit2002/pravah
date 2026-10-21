import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type OrganizationId, type UserId } from '@pravah/kernel';
import { Membership } from '../../domain/membership';
import { type MembershipRepository } from '../../domain/ports';
import { count, exactlyOne, many, mapSupabaseError, one, run } from './client';
import { MembershipRowSchema, toMembershipProps } from './rows';

const TABLE = 'organization_members';

export class SupabaseMembershipRepository implements MembershipRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async findById(organizationId: OrganizationId, id: string): AsyncResult<Membership | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      MembershipRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Membership.rehydrate(toMembershipProps(row.value)));
  }

  async findByUser(organizationId: OrganizationId, userId: UserId): AsyncResult<Membership | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('user_id', userId)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      MembershipRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Membership.rehydrate(toMembershipProps(row.value)));
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly Membership[]> {
    const rows = await many(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('organization_id', organizationId)
        .order('joined_at'),
      MembershipRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Membership.rehydrate(toMembershipProps(r))));
  }

  countActive(organizationId: OrganizationId): AsyncResult<number> {
    return count(
      this.supabase
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', organizationId)
        .eq('status', 'active'),
    );
  }

  countActiveOwners(organizationId: OrganizationId): AsyncResult<number> {
    return count(
      this.supabase
        .from(TABLE)
        .select('id, roles!inner(key, organization_id)', { count: 'exact', head: true })
        .eq('organization_id', organizationId)
        .eq('status', 'active')
        .eq('roles.key', 'owner')
        .is('roles.organization_id', null),
    );
  }

  async changeRole(membership: Membership): AsyncResult<Membership> {
    const p = membership.props;
    const row = await one(
      this.supabase.rpc('org_change_member_role', {
        p_org: p.organizationId,
        p_member_id: p.id,
        p_role_id: p.roleId,
      }),
      MembershipRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_change_member_role returned no row' }));
    return ok(Membership.rehydrate(toMembershipProps(row.value)));
  }

  async save(membership: Membership): AsyncResult<Membership> {
    const p = membership.props;
    const row = await exactlyOne(
      this.supabase
        .from(TABLE)
        .update({
          branch_ids: p.branchIds === null ? null : [...p.branchIds],
          status: p.status,
          title: p.title,
        })
        .eq('id', p.id)
        .eq('organization_id', p.organizationId)
        .eq('version', p.version)
        .select('*')
        .maybeSingle(),
      MembershipRowSchema,
      { record: 'member', expected: p.version },
    );
    if (!row.ok) return row;
    return ok(Membership.rehydrate(toMembershipProps(row.value)));
  }

  async remove(membership: Membership): AsyncResult<void> {
    const p = membership.props;
    const { error } = await run(
      this.supabase.rpc('org_remove_member', { p_org: p.organizationId, p_member_id: p.id }),
    );
    return error ? err(mapSupabaseError(error)) : ok();
  }
}
