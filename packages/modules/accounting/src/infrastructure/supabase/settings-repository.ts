import { DEFAULT_TIMEZONE, Money, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type AccountingSettingsRepository } from '../../domain/ports';
import {
  DEFAULT_ACCOUNTING_SETTINGS,
  withPolicy,
  type AccountingPolicy,
  type AccountingSettings,
} from '../../domain/settings';
import {
  asClientLike,
  one,
  required,
  type AccountingClient,
  type SupabaseClientLike,
} from './client';
import { AccountingSettingsRowSchema, OrganizationSettingsRowSchema } from './rows';

/**
 * Organisation facts from `organizations` (readable by every member) plus the policy row in
 * `accounting_settings`; a missing policy row means the defaults. Reads once per call: reports and
 * postings are cheap enough that caching is not worth stale approval rules.
 */
export class SupabaseAccountingSettingsRepository implements AccountingSettingsRepository {
  private readonly supabase: SupabaseClientLike;

  constructor(client: AccountingClient) {
    this.supabase = asClientLike(client);
  }

  async get(organizationId: OrganizationId): AsyncResult<AccountingSettings> {
    const org = await required(
      this.supabase
        .from('organizations')
        .select('display_name, fiscal_year_start_month, currency, timezone, business_type')
        .eq('id', organizationId)
        .maybeSingle(),
      OrganizationSettingsRowSchema,
      'organizations',
    );
    if (!org.ok) return org;
    const policy = await one(
      this.supabase
        .from('accounting_settings')
        .select('*')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      AccountingSettingsRowSchema,
    );
    if (!policy.ok) return policy;
    const currency = org.value.currency;
    const base: AccountingSettings = {
      organizationName: org.value.display_name,
      fiscalYearStartMonth: org.value.fiscal_year_start_month,
      currency,
      timeZone: org.value.timezone || DEFAULT_TIMEZONE,
      businessType: org.value.business_type,
      requireJournalApproval: DEFAULT_ACCOUNTING_SETTINGS.requireJournalApproval,
      loyaltyPointValue: Money.zero(currency),
      policyVersion: 0,
    };
    if (policy.value === null) return ok(base);
    return ok(
      withPolicy(
        base,
        {
          requireJournalApproval: policy.value.require_journal_approval,
          loyaltyPointValue: Money.of(policy.value.loyalty_point_value_minor, currency),
        },
        policy.value.version,
      ),
    );
  }

  /** `acct_save_settings` checks `organization.manage` and the version (0 = first save). */
  async savePolicy(
    organizationId: OrganizationId,
    policy: AccountingPolicy,
    expectedVersion: number,
  ): AsyncResult<AccountingSettings> {
    const saved = await required(
      this.supabase.rpc('acct_save_settings', {
        p_org: organizationId,
        p_require_journal_approval: policy.requireJournalApproval,
        p_loyalty_point_value_minor: policy.loyaltyPointValue.amount.toString(),
        p_expected_version: expectedVersion,
      }),
      AccountingSettingsRowSchema,
      'acct_save_settings',
    );
    if (!saved.ok) return saved;
    return this.get(organizationId);
  }
}
