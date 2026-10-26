import { CommonErrors, err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { AccountingErrors } from './errors';
import { type AccountId } from './ids';

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const NORMAL_BALANCES = ['debit', 'credit'] as const;
export type NormalBalance = (typeof NORMAL_BALANCES)[number];

/** Assets and expenses grow on the debit side; everything else on the credit side. */
export function normalBalanceFor(type: AccountType): NormalBalance {
  return type === 'asset' || type === 'expense' ? 'debit' : 'credit';
}

/**
 * Roles the posting rules need. One account per role per organization; `expense_<category>` keys map
 * purchasing's expense categories to ledger accounts (fallback `general_expense`).
 */
export const SYSTEM_ACCOUNT_KEYS = [
  'ar',
  'ap',
  'sales',
  'purchases',
  'gst_output_cgst',
  'gst_output_sgst',
  'gst_output_igst',
  'gst_output_cess',
  'vat_output',
  'gst_input',
  'cash',
  'petty_cash',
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
  'fixed_assets',
  'accumulated_depreciation',
  'depreciation_expense',
  'asset_disposal',
  'fx_gain_realized',
  'fx_gain_unrealized',
] as const;
export type SystemAccountKey = (typeof SYSTEM_ACCOUNT_KEYS)[number] | `expense_${string}`;

export const ACCOUNT_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/;
const SYSTEM_KEY_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;
const EXPENSE_KEY_PATTERN = /^expense_[a-z0-9][a-z0-9_]{0,55}$/;

export function isSystemAccountKey(value: unknown): value is SystemAccountKey {
  return (
    typeof value === 'string' &&
    ((SYSTEM_ACCOUNT_KEYS as readonly string[]).includes(value) || EXPENSE_KEY_PATTERN.test(value))
  );
}

export interface Account {
  readonly id: AccountId;
  readonly organizationId: OrganizationId;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  /** Presentation group (current_assets, bank, cash, receivables, ... ); free text, templates seed the vocabulary. */
  readonly groupKey: string;
  readonly parentId: AccountId | null;
  /** Seeded by a template; system accounts cannot be deactivated. */
  readonly isSystem: boolean;
  readonly systemKey: SystemAccountKey | null;
  readonly normalBalance: NormalBalance;
  readonly isBank: boolean;
  readonly isCash: boolean;
  readonly currency: string;
  readonly isActive: boolean;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewAccount {
  readonly organizationId: OrganizationId;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly parentId?: AccountId | null;
  readonly isSystem?: boolean;
  readonly systemKey?: SystemAccountKey | null;
  readonly normalBalance?: NormalBalance;
  readonly isBank?: boolean;
  readonly isCash?: boolean;
  readonly currency?: string;
}

export interface ValidatedNewAccount {
  readonly organizationId: OrganizationId;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly parentId: AccountId | null;
  readonly isSystem: boolean;
  readonly systemKey: SystemAccountKey | null;
  readonly normalBalance: NormalBalance;
  readonly isBank: boolean;
  readonly isCash: boolean;
  readonly currency: string;
}

/** Custom accounts may only take a purchasing category role (`expense_<category>`); the rest are seeded. */
export function isCustomSystemKey(value: string): boolean {
  return EXPENSE_KEY_PATTERN.test(value);
}

/** The editable columns of an account (`UpdateAccount`); omitted fields stay as they are. */
export interface AccountPatch {
  readonly name?: string | undefined;
  readonly groupKey?: string | undefined;
  readonly parentId?: AccountId | null | undefined;
  readonly isActive?: boolean | undefined;
}

/**
 * Applies a patch with the same rules as a new account. System accounts carry the roles posting
 * rules resolve, so they can be renamed and regrouped but never deactivated.
 */
export function applyAccountPatch(
  account: Account,
  patch: AccountPatch,
  now: Date,
): Result<Account> {
  const name = patch.name === undefined ? account.name : patch.name.trim();
  if (name.length < 2 || name.length > 120)
    return err(AccountingErrors.InvalidAccount({ field: 'name' }));
  const groupKey = patch.groupKey === undefined ? account.groupKey : patch.groupKey.trim();
  if (!SYSTEM_KEY_PATTERN.test(groupKey))
    return err(AccountingErrors.InvalidAccount({ field: 'groupKey', value: groupKey }));
  const parentId = patch.parentId === undefined ? account.parentId : patch.parentId;
  if (parentId === account.id)
    return err(AccountingErrors.InvalidAccount({ field: 'parentId', reason: 'self' }));
  const isActive = patch.isActive ?? account.isActive;
  if (!isActive && account.isSystem)
    return err(AccountingErrors.SystemAccountProtected({ accountId: account.id }));
  return ok({ ...account, name, groupKey, parentId, isActive, updatedAt: now });
}

/** Normalises and validates a new account; bank and cash flags only make sense on assets. */
export function validateNewAccount(input: NewAccount): Result<ValidatedNewAccount> {
  const code = input.code.trim();
  const name = input.name.trim();
  if (!ACCOUNT_CODE_PATTERN.test(code))
    return err(AccountingErrors.InvalidAccount({ field: 'code', value: input.code }));
  if (name.length < 2 || name.length > 120)
    return err(AccountingErrors.InvalidAccount({ field: 'name' }));
  if (!(ACCOUNT_TYPES as readonly string[]).includes(input.type))
    return err(AccountingErrors.InvalidAccount({ field: 'type', value: input.type }));
  const groupKey = input.groupKey.trim();
  if (!SYSTEM_KEY_PATTERN.test(groupKey))
    return err(AccountingErrors.InvalidAccount({ field: 'groupKey', value: input.groupKey }));
  if (input.systemKey != null && !isSystemAccountKey(input.systemKey))
    return err(AccountingErrors.InvalidAccount({ field: 'systemKey', value: input.systemKey }));
  const isBank = input.isBank ?? false;
  const isCash = input.isCash ?? false;
  if ((isBank || isCash) && input.type !== 'asset')
    return err(AccountingErrors.InvalidAccount({ field: 'isBank', reason: 'only assets' }));
  if (isBank && isCash)
    return err(AccountingErrors.InvalidAccount({ field: 'isCash', reason: 'bank or cash' }));
  const currency = (input.currency ?? 'INR').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency))
    return err(CommonErrors.ValidationFailed({ field: 'currency', value: input.currency }));
  return ok({
    organizationId: input.organizationId,
    code,
    name,
    type: input.type,
    groupKey,
    parentId: input.parentId ?? null,
    isSystem: input.isSystem ?? false,
    systemKey: input.systemKey ?? null,
    normalBalance: input.normalBalance ?? normalBalanceFor(input.type),
    isBank,
    isCash,
    currency,
  });
}
