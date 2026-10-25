import {
  CommonErrors,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type Page,
  type UserId,
} from '@pravah/kernel';
import { type Contact } from '../../domain/contact';
import { Customer } from '../../domain/customer';
import { groupDuplicatePairs, type DuplicateGroup } from '../../domain/duplicates';
import { CustomerErrors } from '../../domain/errors';
import { type MergePlan } from '../../domain/merge';
import {
  type CustomerListQuery,
  type CustomerRepository,
  type ImportRowResult,
  type ImportUpsertRow,
  type UnitOfWorkMeta,
} from '../../domain/ports';
import { customerCursorOf, parseCustomerCursor } from '../cursor';
import { FUNCTIONS, TABLES, type SupabaseLike } from './client';
import { failed } from './errors';
import {
  CUSTOMER_COLUMNS,
  CustomerRowSchema,
  CustomerUserRowSchema,
  DuplicatePairRowSchema,
  ImportResultRowSchema,
  customerIdOf,
  editableColumns,
  parseRow,
  parseRows,
  profileToJson,
  toCustomerProps,
  userIdOf,
} from './rows';

/**
 * Reads go through the RLS-protected `customers` table; every write that appends an event or touches
 * several rows (create, import, merge) is a SQL function. `save` is a plain update guarded by `version`.
 */
export class SupabaseCustomerRepository implements CustomerRepository {
  constructor(private readonly db: SupabaseLike) {}

  async insert(customer: Customer): AsyncResult<void> {
    const s = customer.snapshot();
    const { error } = await this.db.rpc(FUNCTIONS.create, {
      p_id: s.id,
      p_org: s.organizationId,
      p_profile: profileToJson(s),
      p_source: s.source,
      p_correlation_id: customer.pullEvents()[0]?.correlationId ?? null,
    });
    return error ? failed(error) : ok();
  }

  async findById(organizationId: OrganizationId, id: CustomerId): AsyncResult<Customer | null> {
    const { data, error } = await this.db
      .from(TABLES.customers)
      .select(CUSTOMER_COLUMNS)
      .eq('organization_id', organizationId)
      .eq('id', id)
      .maybeSingle();
    if (error) return failed(error);
    if (data === null || data === undefined) return ok(null);
    const row = parseRow(CustomerRowSchema, data);
    return row.ok ? ok(Customer.rehydrate(toCustomerProps(row.value))) : row;
  }

  async findByIds(
    organizationId: OrganizationId,
    ids: readonly CustomerId[],
  ): AsyncResult<Customer[]> {
    if (ids.length === 0) return ok([]);
    const { data, error } = await this.db
      .from(TABLES.customers)
      .select(CUSTOMER_COLUMNS)
      .eq('organization_id', organizationId)
      .in('id', [...new Set(ids)]);
    if (error) return failed(error);
    const rows = parseRows(CustomerRowSchema, data);
    return rows.ok ? ok(rows.value.map((r) => Customer.rehydrate(toCustomerProps(r)))) : rows;
  }

  async findByContacts(
    organizationId: OrganizationId,
    contacts: readonly Contact[],
  ): AsyncResult<Customer[]> {
    const phones = contacts.filter((c) => c.type === 'phone').map((c) => c.value);
    const emails = contacts.filter((c) => c.type === 'email').map((c) => c.value);
    const found = new Map<string, Customer>();
    for (const [column, values] of [
      ['phone', phones],
      ['email', emails],
    ] as const) {
      if (values.length === 0) continue;
      const { data, error } = await this.db
        .from(TABLES.customers)
        .select(CUSTOMER_COLUMNS)
        .eq('organization_id', organizationId)
        .eq('status', 'active')
        .is('deleted_at', null)
        .in(column, values);
      if (error) return failed(error);
      const rows = parseRows(CustomerRowSchema, data);
      if (!rows.ok) return rows;
      for (const row of rows.value) found.set(row.id, Customer.rehydrate(toCustomerProps(row)));
    }
    return ok([...found.values()]);
  }

  async save(customer: Customer): AsyncResult<Customer> {
    const s = customer.snapshot();
    const { data, error } = await this.db
      .from(TABLES.customers)
      .update(editableColumns(s))
      .eq('organization_id', s.organizationId)
      .eq('id', s.id)
      .eq('version', s.version)
      .select(CUSTOMER_COLUMNS);
    if (error) return failed(error);
    const rows = parseRows(CustomerRowSchema, data);
    if (!rows.ok) return rows;
    const row = rows.value[0];
    if (row === undefined) {
      // Nothing matched: either the row is gone or someone else saved first.
      const current = await this.findById(s.organizationId, s.id);
      if (!current.ok) return current;
      if (current.value === null) return err(CustomerErrors.NotFound({ customerId: s.id }));
      return err(
        CommonErrors.Conflict({
          customerId: s.id,
          expectedVersion: s.version,
          actualVersion: current.value.version,
        }),
      );
    }
    // Linking and merging run inside SQL functions, so a plain save never carries events.
    customer.pullEvents();
    return ok(Customer.rehydrate(toCustomerProps(row)));
  }

  async list(query: CustomerListQuery): AsyncResult<Page<Customer>> {
    const cursor = parseCustomerCursor(query.page.cursor);
    if (!cursor.ok) return cursor;
    const { data, error } = await this.db.rpc(FUNCTIONS.search, {
      p_org: query.organizationId,
      p_search: query.search ?? null,
      p_tags: query.tags === undefined ? null : query.tags.map((t) => t.trim().toLowerCase()),
      p_is_b2b: query.isB2b ?? null,
      p_linked: query.linked ?? null,
      p_include_inactive: query.includeInactive ?? false,
      p_after_created_at: cursor.value?.c ?? null,
      p_after_id: cursor.value?.id ?? null,
      p_limit: query.page.limit + 1,
    });
    if (error) return failed(error);
    const rows = parseRows(CustomerRowSchema, data);
    if (!rows.ok) return rows;
    const customers = rows.value.map((r) => Customer.rehydrate(toCustomerProps(r)));
    return ok(pageFromRows(customers, query.page.limit, (c) => customerCursorOf(c.snapshot())));
  }

  async findDuplicateGroups(
    organizationId: OrganizationId,
    limit: number,
  ): AsyncResult<DuplicateGroup[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.findDuplicates, {
      p_org: organizationId,
      p_limit: limit,
    });
    if (error) return failed(error);
    const rows = parseRows(DuplicatePairRowSchema, data);
    if (!rows.ok) return rows;
    const pairs = rows.value.map((r) => ({
      a: customerIdOf(r.customer_id_a),
      b: customerIdOf(r.customer_id_b),
      score: r.score,
    }));
    return ok(groupDuplicatePairs(pairs).slice(0, limit));
  }

  async upsertImport(
    organizationId: OrganizationId,
    rows: readonly ImportUpsertRow[],
    meta: UnitOfWorkMeta,
  ): AsyncResult<ImportRowResult[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.upsertImport, {
      p_org: organizationId,
      p_rows: rows.map((r) => ({
        rowNumber: r.rowNumber,
        profile: profileToJson(r.profile),
        explicitConsent: r.explicitConsent,
      })),
      p_correlation_id: meta.correlationId ?? null,
    });
    if (error) return failed(error);
    const results = parseRows(ImportResultRowSchema, data);
    if (!results.ok) return results;
    return ok(
      results.value.map((r) => ({
        rowNumber: r.rowNumber,
        action: r.action,
        customerId: r.customerId === null ? null : customerIdOf(r.customerId),
        error: r.error,
      })),
    );
  }

  async merge(plan: MergePlan, meta: UnitOfWorkMeta): AsyncResult<Customer> {
    const { data, error } = await this.db.rpc(FUNCTIONS.merge, {
      p_org: plan.organizationId,
      p_survivor: plan.survivorId,
      p_losers: plan.loserIds,
      p_profile: profileToJson(plan.profile),
      p_correlation_id: meta.correlationId ?? null,
      p_expected_versions: plan.expectedVersions,
    });
    if (error) return failed(error);
    const row = parseRow(CustomerRowSchema, data);
    return row.ok ? ok(Customer.rehydrate(toCustomerProps(row.value))) : row;
  }

  async findUserIds(
    customerIds: readonly CustomerId[],
  ): AsyncResult<ReadonlyMap<CustomerId, UserId>> {
    const out = new Map<CustomerId, UserId>();
    if (customerIds.length === 0) return ok(out);
    const { data, error } = await this.db.rpc(FUNCTIONS.userIds, { p_customer_ids: customerIds });
    if (error) return failed(error);
    const rows = parseRows(CustomerUserRowSchema, data);
    if (!rows.ok) return rows;
    for (const row of rows.value) out.set(customerIdOf(row.customer_id), userIdOf(row.user_id));
    return ok(out);
  }
}
