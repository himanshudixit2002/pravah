import { err, ok, type AsyncResult, type OrganizationId, type Result } from '@pravah/kernel';
import { type Account } from '../domain/account';
import { AccountMapping } from '../domain/account-mapping';
import { type BankAccount } from '../domain/bank';
import { AccountingErrors } from '../domain/errors';
import { type AccountId } from '../domain/ids';
import { type AccountingSettings } from '../domain/settings';
import { type AccountingDeps } from './deps';

/** The chart, its system-role mapping and the organisation's settings: what every posting needs. */
export interface LedgerContext {
  readonly organizationId: OrganizationId;
  readonly accounts: readonly Account[];
  readonly byId: ReadonlyMap<AccountId, Account>;
  readonly mapping: AccountMapping;
  readonly settings: AccountingSettings;
  readonly bankAccounts: readonly BankAccount[];
}

export async function loadLedgerContext(
  deps: Pick<AccountingDeps, 'accounts' | 'settings' | 'bankAccounts'>,
  organizationId: OrganizationId,
): AsyncResult<LedgerContext> {
  const settings = await deps.settings.get(organizationId);
  if (!settings.ok) return settings;
  const accounts = await deps.accounts.list(organizationId, { includeInactive: true });
  if (!accounts.ok) return accounts;
  const bankAccounts = await deps.bankAccounts.list(organizationId);
  if (!bankAccounts.ok) return bankAccounts;
  return ok({
    organizationId,
    accounts: accounts.value,
    byId: new Map(accounts.value.map((a) => [a.id, a])),
    mapping: AccountMapping.fromAccounts(accounts.value),
    settings: settings.value,
    bankAccounts: bankAccounts.value,
  });
}

/** Every line must name an active account of this organisation (the database re-checks it). */
export function checkAccountsExist(
  context: LedgerContext,
  accountIds: readonly AccountId[],
): Result<void> {
  for (const id of accountIds) {
    const account = context.byId.get(id);
    if (!account) return err(AccountingErrors.AccountNotFound({ accountId: id }));
    if (!account.isActive) return err(AccountingErrors.AccountInactive({ accountId: id }));
  }
  return ok();
}
