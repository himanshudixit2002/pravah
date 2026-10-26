import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { applyAccountPatch } from '../domain/account';
import { AccountingErrors } from '../domain/errors';
import { type AccountId } from '../domain/ids';
import {
  UpdateAccountInputSchema,
  type AccountDto,
  type UpdateAccountInput,
} from '../contracts/accounts';
import { PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toAccountDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'accounts' | 'entitlements'>;

/**
 * Renames, regroups, re-parents or (de)activates an account (`ledger.post`, every plan). The code,
 * type and role never change: posted lines keep pointing at what they meant. System accounts cannot
 * be deactivated; the database guard (`accounts_guard`) applies the same rules to direct writes.
 */
export class UpdateAccountUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: UpdateAccountInput, ctx: ActorContext): AsyncResult<AccountDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, null);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateAccountInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const found = await this.deps.accounts.findById(orgId.value, p.accountId as AccountId);
    if (!found.ok) return found;
    const account = found.value;
    if (account === null) return err(AccountingErrors.AccountNotFound({ accountId: p.accountId }));
    if (account.version !== p.expectedVersion)
      return err(
        CommonErrors.Conflict({
          record: 'account',
          actual: account.version,
          expected: p.expectedVersion,
        }),
      );
    const parentId = p.parentId === undefined ? undefined : (p.parentId as AccountId | null);
    if (parentId !== undefined && parentId !== null) {
      const parent = await this.deps.accounts.findById(orgId.value, parentId);
      if (!parent.ok) return parent;
      if (parent.value === null)
        return err(AccountingErrors.AccountNotFound({ accountId: parentId }));
      if (parent.value.type !== account.type)
        return err(
          AccountingErrors.InvalidAccount({ field: 'parentId', reason: 'parent type differs' }),
        );
    }
    const patched = applyAccountPatch(
      account,
      { name: p.name, groupKey: p.groupKey, parentId, isActive: p.isActive },
      ctx.clock.now(),
    );
    if (!patched.ok) return patched;
    const saved = await this.deps.accounts.save(patched.value);
    if (!saved.ok) return saved;
    return ok(toAccountDto(saved.value));
  }
}
