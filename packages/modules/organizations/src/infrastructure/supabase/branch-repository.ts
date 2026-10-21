import { type SupabaseClient } from '@supabase/supabase-js';
import { err, ok, type AsyncResult, type BranchId, type OrganizationId } from '@pravah/kernel';
import { Branch } from '../../domain/branch';
import { type BranchRepository } from '../../domain/ports';
import { count, exactlyOne, many, mapSupabaseError, one } from './client';
import { BranchRowSchema, toBranchProps, toBranchUpdate } from './rows';

const TABLE = 'branches';

export class SupabaseBranchRepository implements BranchRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async findById(organizationId: OrganizationId, id: BranchId): AsyncResult<Branch | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      BranchRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : Branch.rehydrate(toBranchProps(row.value)));
  }

  async list(
    organizationId: OrganizationId,
    options: { includeInactive?: boolean } = {},
  ): AsyncResult<readonly Branch[]> {
    let query = this.supabase
      .from(TABLE)
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null);
    if (!(options.includeInactive ?? false)) query = query.eq('is_active', true);
    const rows = await many(
      query.order('is_default', { ascending: false }).order('name'),
      BranchRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => Branch.rehydrate(toBranchProps(r))));
  }

  countActive(organizationId: OrganizationId): AsyncResult<number> {
    return count(
      this.supabase
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('organization_id', organizationId)
        .eq('is_active', true)
        .is('deleted_at', null),
    );
  }

  async create(branch: Branch): AsyncResult<Branch> {
    const p = branch.props;
    const row = await one(
      this.supabase.rpc('org_create_branch', {
        p_id: p.id,
        p_org: p.organizationId,
        p_name: p.name,
        p_code: p.code,
        p_address: p.address,
        p_latitude: p.latitude,
        p_longitude: p.longitude,
        p_phone: p.phone,
        p_email: p.email,
        p_opening_hours: p.openingHours,
        p_gstin: p.gstin,
      }),
      BranchRowSchema,
    );
    if (!row.ok) return row;
    if (row.value === null)
      return err(mapSupabaseError({ message: 'org_create_branch returned no row' }));
    return ok(Branch.rehydrate(toBranchProps(row.value)));
  }

  async save(branch: Branch): AsyncResult<Branch> {
    const p = branch.props;
    const row = await exactlyOne(
      this.supabase
        .from(TABLE)
        .update(toBranchUpdate(p))
        .eq('id', p.id)
        .eq('organization_id', p.organizationId)
        .eq('version', p.version)
        .select('*')
        .maybeSingle(),
      BranchRowSchema,
      { record: 'branch', expected: p.version },
    );
    if (!row.ok) return row;
    return ok(Branch.rehydrate(toBranchProps(row.value)));
  }
}
