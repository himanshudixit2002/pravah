import { type AccountDto, type AccountType } from '@pravah/accounting';

/** What pickers need of an account; plain data so Server Components can pass it to forms. */
export interface AccountOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: AccountType;
  readonly groupKey: string;
  readonly isBank: boolean;
  readonly isCash: boolean;
  readonly isActive: boolean;
  readonly isSystem: boolean;
  readonly systemKey: string | null;
  readonly parentId: string | null;
  readonly version: number;
}

export function toAccountOption(account: AccountDto): AccountOption {
  return {
    id: account.id,
    code: account.code,
    name: account.name,
    type: account.type,
    groupKey: account.groupKey,
    isBank: account.isBank,
    isCash: account.isCash,
    isActive: account.isActive,
    isSystem: account.isSystem,
    systemKey: account.systemKey,
    parentId: account.parentId,
    version: account.version,
  };
}

/** Active accounts in code order, optionally of some types only. */
export function selectableAccounts(
  accounts: readonly AccountOption[],
  types?: readonly AccountType[],
): AccountOption[] {
  return accounts
    .filter((account) => account.isActive && (types === undefined || types.includes(account.type)))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
}

export function accountLabel(account: Pick<AccountOption, 'code' | 'name'>): string {
  return `${account.code} · ${account.name}`;
}
