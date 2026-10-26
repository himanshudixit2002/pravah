import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type OrganizationId,
  type Page,
} from '@pravah/kernel';
import { z } from 'zod';
import { type VendorListQuery, type VendorRepository } from '../../domain/ports';
import { type VendorId } from '../../domain/types';
import { type VendorProps } from '../../domain/vendor';
import { afterCursor, filterValue, many, one, type PurchasingClientLike } from './client';
import { VendorRowSchema, toVendor, vendorColumns } from './rows-masters';

const VendorListRow = VendorRowSchema.extend({ name_key: z.string() });

/** Characters that would break a PostgREST `or` filter or act as wildcards are dropped. */
export function searchTerm(raw: string | null): string | null {
  if (raw === null) return null;
  const term = raw.replace(/[,()*%"\\:]/g, ' ').trim();
  return term.length === 0 ? null : term;
}

/** Vendors through PostgREST under RLS (purchase.manage writes, readers per the select policy). */
export class SupabaseVendorRepository implements VendorRepository {
  constructor(private readonly client: PurchasingClientLike) {}

  async insert(vendor: VendorProps): AsyncResult<VendorProps> {
    const row = await one(
      this.client
        .from('vendors')
        .insert({ id: vendor.id, organization_id: vendor.organizationId, ...vendorColumns(vendor) })
        .select('*')
        .maybeSingle(),
      VendorRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Unexpected({ reason: 'the vendor insert returned no row' }))
      : ok(toVendor(row.value));
  }

  async save(vendor: VendorProps): AsyncResult<VendorProps> {
    const row = await one(
      this.client
        .from('vendors')
        .update(vendorColumns(vendor))
        .eq('id', vendor.id)
        .eq('organization_id', vendor.organizationId)
        .eq('version', vendor.version)
        .select('*')
        .maybeSingle(),
      VendorRowSchema,
    );
    if (!row.ok) return row;
    return row.value === null
      ? err(CommonErrors.Conflict({ record: 'vendor', expected: vendor.version }))
      : ok(toVendor(row.value));
  }

  async findById(organizationId: OrganizationId, id: VendorId): AsyncResult<VendorProps | null> {
    const row = await one(
      this.client
        .from('vendors')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('id', id)
        .maybeSingle(),
      VendorRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toVendor(row.value)) : row;
  }

  async findByIds(
    organizationId: OrganizationId,
    ids: readonly VendorId[],
  ): AsyncResult<readonly VendorProps[]> {
    if (ids.length === 0) return ok([]);
    const rows = await many(
      this.client.from('vendors').select('*').eq('organization_id', organizationId).in('id', ids),
      VendorRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toVendor)) : rows;
  }

  async list(query: VendorListQuery): AsyncResult<Page<VendorProps>> {
    let builder = this.client
      .from('vendors')
      .select('*')
      .eq('organization_id', query.organizationId);
    if (!query.includeArchived) builder = builder.is('deleted_at', null);
    const term = searchTerm(query.search);
    const search =
      term === null
        ? null
        : ['name', 'legal_name', 'gstin', 'phone', 'email']
            .map((c) => `${c}.ilike.${filterValue(`*${term}*`)}`)
            .join(',');
    const after = query.cursor === null ? null : decodeCursor<[string, string]>(query.cursor);
    const keyset = after === null ? null : afterCursor('name_key', after[0], after[1], 'asc');
    if (search !== null && keyset !== null)
      builder = builder.or(`and(or(${search}),or(${keyset}))`);
    else if (search !== null) builder = builder.or(search);
    else if (keyset !== null) builder = builder.or(keyset);
    const rows = await many(
      builder
        .order('name_key', { ascending: true })
        .order('id', { ascending: true })
        .limit(query.limit + 1),
      VendorListRow,
    );
    if (!rows.ok) return rows;
    const page = pageFromRows(rows.value, query.limit, (r) => encodeCursor([r.name_key, r.id]));
    return ok({ items: page.items.map(toVendor), nextCursor: page.nextCursor });
  }
}
