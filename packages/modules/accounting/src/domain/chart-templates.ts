import { err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import {
  type Account,
  type AccountType,
  type NormalBalance,
  type SystemAccountKey,
  type ValidatedNewAccount,
  normalBalanceFor,
} from './account';
import { AccountingErrors } from './errors';
import { type AccountId } from './ids';

export const CHART_TEMPLATE_KEYS = ['retail', 'food', 'services'] as const;
export type ChartTemplateKey = (typeof CHART_TEMPLATE_KEYS)[number];

export interface ChartTemplateAccount {
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly systemKey: SystemAccountKey | null;
  readonly normalBalance: NormalBalance;
  readonly isBank: boolean;
  readonly isCash: boolean;
  /** Code of the parent account in the same template, when nested. */
  readonly parentCode: string | null;
}

export interface ChartTemplate {
  readonly key: ChartTemplateKey;
  readonly name: string;
  readonly accounts: readonly ChartTemplateAccount[];
}

type Spec = [
  code: string,
  name: string,
  type: AccountType,
  groupKey: string,
  systemKey?: SystemAccountKey | null,
  flags?: { bank?: boolean; cash?: boolean; normal?: NormalBalance; parent?: string },
];

function account(spec: Spec): ChartTemplateAccount {
  const [code, name, type, groupKey, systemKey = null, flags = {}] = spec;
  return {
    code,
    name,
    type,
    groupKey,
    systemKey,
    normalBalance: flags.normal ?? normalBalanceFor(type),
    isBank: flags.bank ?? false,
    isCash: flags.cash ?? false,
    parentCode: flags.parent ?? null,
  };
}

/** Every business type shares this core; the posting rules depend on its system keys. */
const BASE: readonly Spec[] = [
  ['1000', 'Cash in Hand', 'asset', 'cash', 'cash', { cash: true }],
  ['1010', 'Petty Cash', 'asset', 'cash', 'petty_cash', { cash: true }],
  ['1100', 'Bank Account', 'asset', 'bank', 'bank', { bank: true }],
  ['1200', 'Accounts Receivable', 'asset', 'receivables', 'ar'],
  ['1300', 'Inventory', 'asset', 'inventory', 'inventory'],
  ['1400', 'GST Input Credit', 'asset', 'tax_assets', 'gst_input'],
  ['1500', 'Fixed Assets', 'asset', 'fixed_assets', 'fixed_assets'],
  [
    '1510',
    'Accumulated Depreciation',
    'asset',
    'fixed_assets',
    'accumulated_depreciation',
    { normal: 'credit' },
  ],
  ['2000', 'Accounts Payable', 'liability', 'payables', 'ap'],
  ['2010', 'Goods Received Not Invoiced', 'liability', 'payables', 'grni'],
  ['2100', 'GST Output CGST', 'liability', 'tax_liabilities', 'gst_output_cgst'],
  ['2110', 'GST Output SGST', 'liability', 'tax_liabilities', 'gst_output_sgst'],
  ['2120', 'GST Output IGST', 'liability', 'tax_liabilities', 'gst_output_igst'],
  ['2130', 'GST Output Cess', 'liability', 'tax_liabilities', 'gst_output_cess'],
  ['2140', 'VAT Output', 'liability', 'tax_liabilities', 'vat_output'],
  ['2200', 'Loyalty Points Liability', 'liability', 'customer_liabilities', 'loyalty_liability'],
  ['2300', 'Loans Payable', 'liability', 'loans', null],
  ['3000', "Owner's Capital", 'equity', 'equity', null],
  ['3100', 'Opening Balance Equity', 'equity', 'equity', 'opening_balance_equity'],
  ['3200', 'Retained Earnings', 'equity', 'retained_earnings', 'retained_earnings'],
  ['4000', 'Sales', 'income', 'sales', 'sales'],
  ['4100', 'Other Income', 'income', 'other_income', null],
  ['4300', 'Realised Exchange Gain / Loss', 'income', 'other_income', 'fx_gain_realized'],
  ['4310', 'Unrealised Exchange Gain / Loss', 'income', 'other_income', 'fx_gain_unrealized'],
  ['4320', 'Profit / Loss on Sale of Assets', 'income', 'other_income', 'asset_disposal'],
  ['4900', 'Rounding Off', 'income', 'other_income', 'rounding_off'],
  ['5000', 'Cost of Goods Sold', 'expense', 'cogs', 'cogs'],
  ['5010', 'Purchases', 'expense', 'cogs', 'purchases'],
  ['5100', 'General Expenses', 'expense', 'operating_expenses', 'general_expense'],
  ['5110', 'Rent', 'expense', 'operating_expenses', 'expense_rent'],
  ['5120', 'Salaries and Wages', 'expense', 'operating_expenses', 'expense_salaries'],
  ['5130', 'Electricity and Utilities', 'expense', 'operating_expenses', 'expense_utilities'],
  ['5140', 'Office Supplies', 'expense', 'operating_expenses', 'expense_supplies'],
  ['5150', 'Marketing and Advertising', 'expense', 'operating_expenses', 'expense_marketing'],
  ['5160', 'Travel and Conveyance', 'expense', 'operating_expenses', 'expense_travel'],
  ['5170', 'Repairs and Maintenance', 'expense', 'operating_expenses', 'expense_maintenance'],
  ['5180', 'Professional Fees', 'expense', 'operating_expenses', 'expense_professional_fees'],
  ['5190', 'Telephone and Internet', 'expense', 'operating_expenses', 'expense_telephone'],
  ['5200', 'Depreciation', 'expense', 'operating_expenses', 'depreciation_expense'],
  ['5300', 'Discount Allowed', 'expense', 'promotional', 'discount_allowed'],
  ['5310', 'Promotional Expense', 'expense', 'promotional', 'promotional_expense'],
  ['5320', 'Loyalty Points Expense', 'expense', 'promotional', 'loyalty_expense'],
  ['5400', 'Bank Charges', 'expense', 'finance_charges', 'bank_charges'],
];

const RETAIL_EXTRA: readonly Spec[] = [
  ['4010', 'Online Sales', 'income', 'sales', null],
  ['1310', 'Goods in Transit', 'asset', 'inventory', null],
  ['5210', 'Packaging', 'expense', 'operating_expenses', 'expense_packaging'],
  ['5220', 'Shipping and Delivery', 'expense', 'operating_expenses', 'expense_shipping'],
];

const FOOD_EXTRA: readonly Spec[] = [
  ['4010', 'Dine-in Sales', 'income', 'sales', null],
  ['4020', 'Delivery and Takeaway Sales', 'income', 'sales', null],
  ['5210', 'Kitchen Consumables', 'expense', 'operating_expenses', 'expense_kitchen'],
  ['5220', 'Packaging', 'expense', 'operating_expenses', 'expense_packaging'],
  [
    '5230',
    'Delivery Partner Commission',
    'expense',
    'operating_expenses',
    'expense_delivery_commission',
  ],
];

const SERVICES_EXTRA: readonly Spec[] = [
  ['4010', 'Service Revenue', 'income', 'sales', null],
  ['2310', 'Advances from Customers', 'liability', 'customer_liabilities', null],
  ['5210', 'Subcontractor Charges', 'expense', 'operating_expenses', 'expense_subcontractor'],
  ['5220', 'Software Subscriptions', 'expense', 'operating_expenses', 'expense_software'],
];

const TEMPLATES: Readonly<Record<ChartTemplateKey, ChartTemplate>> = {
  retail: { key: 'retail', name: 'Retail shop', accounts: [...BASE, ...RETAIL_EXTRA].map(account) },
  food: { key: 'food', name: 'Food and beverage', accounts: [...BASE, ...FOOD_EXTRA].map(account) },
  services: {
    key: 'services',
    name: 'Services',
    accounts: [...BASE, ...SERVICES_EXTRA].map(account),
  },
};

export function isChartTemplateKey(value: unknown): value is ChartTemplateKey {
  return typeof value === 'string' && (CHART_TEMPLATE_KEYS as readonly string[]).includes(value);
}

export function chartTemplate(key: string): Result<ChartTemplate> {
  return isChartTemplateKey(key)
    ? ok(TEMPLATES[key])
    : err(AccountingErrors.ChartTemplateUnknown({ key }));
}

export function chartTemplates(): readonly ChartTemplate[] {
  return CHART_TEMPLATE_KEYS.map((key) => TEMPLATES[key]);
}

/** Organisation business types and marketplace category keys map onto a template; unknown ones get retail. */
export function templateKeyForBusinessType(
  businessType: string | null | undefined,
): ChartTemplateKey {
  const key = (businessType ?? '').toLowerCase();
  if (/(food|restaurant|cafe|bakery|kitchen|catering|sweets)/.test(key)) return 'food';
  if (/(service|salon|clinic|repair|consult|tutor|gym|spa|agency|studio)/.test(key))
    return 'services';
  return 'retail';
}

export interface TemplateAccountRecord extends ValidatedNewAccount {
  readonly id: AccountId;
}

/** Turns a template into account records for one organisation, resolving parent codes to ids. */
export function instantiateTemplate(
  template: ChartTemplate,
  organizationId: OrganizationId,
  nextId: () => AccountId,
  currency = 'INR',
): readonly TemplateAccountRecord[] {
  const idsByCode = new Map<string, AccountId>();
  for (const account of template.accounts) idsByCode.set(account.code, nextId());
  return template.accounts.map((account) => ({
    id: idsByCode.get(account.code) ?? nextId(),
    organizationId,
    code: account.code,
    name: account.name,
    type: account.type,
    groupKey: account.groupKey,
    parentId: account.parentCode === null ? null : (idsByCode.get(account.parentCode) ?? null),
    isSystem: true,
    systemKey: account.systemKey,
    normalBalance: account.normalBalance,
    isBank: account.isBank,
    isCash: account.isCash,
    currency,
  }));
}

/** Materialises template records as full accounts (in-memory adapters and tests). */
export function accountFromRecord(record: TemplateAccountRecord, now: Date): Account {
  return { ...record, isActive: true, version: 1, createdAt: now, updatedAt: now };
}
