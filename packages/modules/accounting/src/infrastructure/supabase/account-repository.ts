import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type Account } from '../../domain/account';
import { type AccountId } from '../../domain/ids';
import { type AccountRepository, type NewAccountRecord } from '../../domain/ports';
import {
  asClientLike,
  exactlyOne,
  many,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import { AccountRowSchema, toAccount, toAccountInsert } from './rows';

const TABLE = 'accounts';
const InitializeResultSchema = z.object({
  created: z.number().int(),
  accounts: z.array(AccountRowSchema),
});

/**
 * Chart of accounts. Custom accounts are inserted and edited through RLS (`ledger.post`, with the
 * `accounts_guard` trigger protecting roles and types); templates go through `acct_initialize_chart`.
 */
export class SupabaseAccountRepository implements AccountRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async findById(organizationId: OrganizationId, id: AccountId): AsyncResult<Account | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      AccountRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toAccount(row.value));
  }

  async findByCode(organizationId: OrganizationId, code: string): AsyncResult<Account | null> {
    const row = await one(
      this.supabase
        .from(TABLE)
        .select('*')
        .eq('code', code)
        .eq('organization_id', organizationId)
        .is('deleted_at', null)
        .maybeSingle(),
      AccountRowSchema,
    );
    if (!row.ok) return row;
    return ok(row.value === null ? null : toAccount(row.value));
  }

  async list(
    organizationId: OrganizationId,
    options: { readonly includeInactive?: boolean } = {},
  ): AsyncResult<readonly Account[]> {
    let query = this.supabase
      .from(TABLE)
      .select('*')
      .eq('organization_id', organizationId)
      .is('deleted_at', null);
    if (!(options.includeInactive ?? false)) query = query.eq('is_active', true);
    const rows = await many(query.order('code'), AccountRowSchema);
    if (!rows.ok) return rows;
    return ok(rows.value.map(toAccount));
  }

  async create(record: NewAccountRecord): AsyncResult<Account> {
    const row = await required(
      this.supabase.from(TABLE).insert(toAccountInsert(record)).select('*').single(),
      AccountRowSchema,
      'accounts insert',
    );
    if (!row.ok) return row;
    return ok(toAccount(row.value));
  }

  async initialize(
    organizationId: OrganizationId,
    records: readonly NewAccountRecord[],
  ): AsyncResult<{ created: number; accounts: readonly Account[] }> {
    const result = await required(
      this.supabase.rpc('acct_initialize_chart', {
        p_org: organizationId,
        p_accounts: records.map(toAccountInsert),
      }),
      InitializeResultSchema,
      'acct_initialize_chart',
    );
    if (!result.ok) return result;
    return ok({ created: result.value.created, accounts: result.value.accounts.map(toAccount) });
  }

  async save(account: Account): AsyncResult<Account> {
    const row = await exactlyOne(
      this.supabase
        .from(TABLE)
        .update({
          name: account.name,
          group_key: account.groupKey,
          parent_id: account.parentId,
          is_active: account.isActive,
        })
        .eq('id', account.id)
        .eq('organization_id', account.organizationId)
        .eq('version', account.version)
        .select('*')
        .maybeSingle(),
      AccountRowSchema,
      { record: 'account', expected: account.version },
    );
    if (!row.ok) return row;
    return ok(toAccount(row.value));
  }
}
