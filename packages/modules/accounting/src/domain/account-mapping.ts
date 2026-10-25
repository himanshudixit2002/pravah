import { err, ok, type Result } from '@pravah/kernel';
import { type Account, type SystemAccountKey } from './account';
import { AccountingErrors } from './errors';
import { type AccountId } from './ids';

export const TAX_TYPES = ['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE'] as const;
export type TaxType = (typeof TAX_TYPES)[number];

/** System roles the auto-posting rules need before any event can be posted. */
export const REQUIRED_MAPPING_KEYS: readonly SystemAccountKey[] = [
  'ar',
  'ap',
  'sales',
  'gst_output_cgst',
  'gst_output_sgst',
  'gst_output_igst',
  'gst_output_cess',
  'gst_input',
  'cash',
  'bank',
  'cogs',
  'inventory',
  'grni',
  'discount_allowed',
  'promotional_expense',
  'loyalty_liability',
  'loyalty_expense',
  'bank_charges',
  'rounding_off',
  'opening_balance_equity',
  'retained_earnings',
  'general_expense',
];

/**
 * Resolves system roles (AR, Sales, GST Output CGST, ...) to the organisation's ledger accounts.
 * Built from the chart once per posting; a missing role is a configuration error, never a silent skip.
 */
export class AccountMapping {
  private constructor(
    private readonly byKey: ReadonlyMap<string, Account>,
    private readonly byId: ReadonlyMap<AccountId, Account>,
  ) {}

  static fromAccounts(accounts: readonly Account[]): AccountMapping {
    const byKey = new Map<string, Account>();
    const byId = new Map<AccountId, Account>();
    for (const account of accounts) {
      byId.set(account.id, account);
      if (account.systemKey !== null && account.isActive && !byKey.has(account.systemKey)) {
        byKey.set(account.systemKey, account);
      }
    }
    return new AccountMapping(byKey, byId);
  }

  get(key: SystemAccountKey): AccountId | null {
    return this.byKey.get(key)?.id ?? null;
  }

  account(id: AccountId): Account | null {
    return this.byId.get(id) ?? null;
  }

  require(key: SystemAccountKey): Result<AccountId> {
    const id = this.get(key);
    return id === null ? err(AccountingErrors.MappingMissing({ key })) : ok(id);
  }

  missingKeys(): readonly SystemAccountKey[] {
    return REQUIRED_MAPPING_KEYS.filter((key) => !this.byKey.has(key));
  }

  /** Output tax liability per tax type; `NONE` has no account. */
  taxOutput(taxType: TaxType): Result<AccountId> {
    switch (taxType) {
      case 'CGST':
        return this.require('gst_output_cgst');
      case 'SGST':
        return this.require('gst_output_sgst');
      case 'IGST':
        return this.require('gst_output_igst');
      case 'CESS':
        return this.require('gst_output_cess');
      case 'VAT':
        return this.require('vat_output');
      case 'NONE':
        return err(AccountingErrors.MappingMissing({ key: 'NONE', reason: 'no tax account' }));
    }
  }

  /** Expense account for a purchasing category key, falling back to General Expenses. */
  expenseFor(categoryKey: string | null | undefined): Result<AccountId> {
    if (categoryKey) {
      const normalised = categoryKey
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      const specific = this.get(`expense_${normalised}`);
      if (specific !== null) return ok(specific);
    }
    return this.require('general_expense');
  }
}
