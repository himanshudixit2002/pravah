import {
  asId,
  ok,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { z } from 'zod';
import { UuidSchema } from '@pravah/events';
import {
  type CustomerUserLookup,
  type OrganizationLookup,
  type OrganizationMemberLookup,
  type OrganizationSummary,
  type UserContact,
  type UserContactLookup,
} from '../../domain/ports';
import { FUNCTIONS, type SupabaseLike } from './client';
import { failed } from './errors';
import {
  CustomerUserRowSchema,
  OrganizationSummaryRowSchema,
  UserContactRowSchema,
  parseRows,
  toCustomerLink,
  toOrganizationSummary,
  toUserContact,
} from './rows';

/** Members holding a permission, resolved in SQL from `organization_members` and `roles` (service role). */
export class SupabaseOrganizationMemberLookup implements OrganizationMemberLookup {
  constructor(private readonly db: SupabaseLike) {}

  async findUserIdsWithPermission(
    organizationId: OrganizationId,
    permission: string,
  ): AsyncResult<readonly UserId[]> {
    const { data, error } = await this.db.rpc(FUNCTIONS.memberUserIds, {
      p_org: organizationId,
      p_permission: permission,
    });
    if (error) return failed(error);
    const rows = parseRows(z.object({ user_id: UuidSchema }), data);
    if (!rows.ok) return rows;
    return ok(rows.value.map((r) => asId<'UserId'>(r.user_id)));
  }
}

/**
 * Reads `public.customers.user_id` through a SQL function that checks `to_regclass` first, so the
 * lookup is safe before the customers migration exists (it simply finds nobody).
 */
export class SupabaseCustomerUserLookup implements CustomerUserLookup {
  constructor(private readonly db: SupabaseLike) {}

  async findUserIds(
    customerIds: readonly CustomerId[],
  ): AsyncResult<ReadonlyMap<CustomerId, UserId>> {
    if (customerIds.length === 0) return ok(new Map());
    const { data, error } = await this.db.rpc(FUNCTIONS.customerUsers, {
      p_customer_ids: customerIds,
    });
    if (error) return failed(error);
    const rows = parseRows(CustomerUserRowSchema, data);
    if (!rows.ok) return rows;
    return ok(new Map(rows.value.map(toCustomerLink)));
  }
}

/** auth.users plus the identity profile (locale, timezone) when that table exists. */
export class SupabaseUserContactLookup implements UserContactLookup {
  constructor(private readonly db: SupabaseLike) {}

  async findContacts(userIds: readonly UserId[]): AsyncResult<ReadonlyMap<UserId, UserContact>> {
    if (userIds.length === 0) return ok(new Map());
    const { data, error } = await this.db.rpc(FUNCTIONS.userContacts, { p_user_ids: userIds });
    if (error) return failed(error);
    const rows = parseRows(UserContactRowSchema, data);
    if (!rows.ok) return rows;
    return ok(new Map(rows.value.map((row) => [asId<'UserId'>(row.user_id), toUserContact(row)])));
  }

  async findUserIdByContact(contact: {
    readonly email: string | null;
    readonly phone: string | null;
  }): AsyncResult<UserId | null> {
    if (!contact.email && !contact.phone) return ok(null);
    const { data, error } = await this.db.rpc(FUNCTIONS.userByContact, {
      p_email: contact.email,
      p_phone: contact.phone,
    });
    if (error) return failed(error);
    const parsed = UuidSchema.nullable().safeParse(data ?? null);
    if (!parsed.success) return ok(null);
    return ok(parsed.data ? asId<'UserId'>(parsed.data) : null);
  }
}

export class SupabaseOrganizationLookup implements OrganizationLookup {
  constructor(private readonly db: SupabaseLike) {}

  async findSummaries(
    ids: readonly OrganizationId[],
  ): AsyncResult<ReadonlyMap<OrganizationId, OrganizationSummary>> {
    if (ids.length === 0) return ok(new Map());
    const { data, error } = await this.db
      .from('organizations')
      .select('id, display_name, timezone')
      .in('id', ids);
    if (error) return failed(error);
    const rows = parseRows(OrganizationSummaryRowSchema, data);
    if (!rows.ok) return rows;
    return ok(
      new Map(
        rows.value.map((row) => [asId<'OrganizationId'>(row.id), toOrganizationSummary(row)]),
      ),
    );
  }
}
