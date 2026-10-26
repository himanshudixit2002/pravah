import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isSystemAccountKey, validateNewAccount } from '../domain/account';
import { AccountingErrors } from '../domain/errors';
import { type AccountId } from '../domain/ids';
import {
  CreateAccountInputSchema,
  type AccountDto,
  type CreateAccountInput,
} from '../contracts/accounts';
import { PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toAccountDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'accounts' | 'ids' | 'entitlements'>;

/**
 * Adds a custom account or group under one of the five types (`ledger.post`, every plan: small
 * businesses add their own expense heads). Codes are unique per organisation; a parent must share
 * the child's type so reports never mix an asset into a liability group. A custom account may take
 * one role, `expense_<category>`, so a purchasing expense category posts to it.
 */
export class CreateAccountUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateAccountInput, ctx: ActorContext): AsyncResult<AccountDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.post, null);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateAccountInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const validated = validateNewAccount({
      organizationId: orgId.value,
      code: p.code,
      name: p.name,
      type: p.type,
      groupKey: p.groupKey,
      parentId: p.parentId as AccountId | null,
      ...(p.normalBalance === undefined ? {} : { normalBalance: p.normalBalance }),
      isBank: p.isBank,
      isCash: p.isCash,
      currency: p.currency,
      ...(p.systemKey !== null && isSystemAccountKey(p.systemKey)
        ? { systemKey: p.systemKey }
        : {}),
    });
    if (!validated.ok) return validated;
    const account = validated.value;
    if (account.parentId !== null) {
      const parent = await this.deps.accounts.findById(orgId.value, account.parentId);
      if (!parent.ok) return parent;
      if (parent.value === null)
        return err(AccountingErrors.AccountNotFound({ accountId: account.parentId }));
      if (parent.value.type !== account.type)
        return err(
          AccountingErrors.InvalidAccount({ field: 'parentId', reason: 'parent type differs' }),
        );
    }
    const existing = await this.deps.accounts.findByCode(orgId.value, account.code);
    if (!existing.ok) return existing;
    if (existing.value !== null)
      return err(AccountingErrors.AccountCodeExists({ code: account.code }));
    if (account.systemKey !== null) {
      const peers = await this.deps.accounts.list(orgId.value);
      if (!peers.ok) return peers;
      if (peers.value.some((a) => a.systemKey === account.systemKey))
        return err(
          AccountingErrors.InvalidAccount({ field: 'systemKey', reason: 'role already mapped' }),
        );
    }
    const created = await this.deps.accounts.create({
      id: this.deps.ids.next<'AccountId'>(),
      ...account,
    });
    if (!created.ok) return created;
    return ok(toAccountDto(created.value));
  }
}
