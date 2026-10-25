import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListAccountsInputSchema,
  type AccountDto,
  type ListAccountsInput,
} from '../../contracts/accounts';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toAccountDto } from '../dto';
import { parseInput } from '../validate';

export class ListAccountsQuery {
  constructor(private readonly deps: Pick<AccountingDeps, 'accounts'>) {}

  async execute(input: ListAccountsInput, ctx: ActorContext): AsyncResult<readonly AccountDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListAccountsInputSchema, input);
    if (!parsed.ok) return parsed;
    const accounts = await this.deps.accounts.list(orgId.value, {
      includeInactive: parsed.value.includeInactive,
    });
    if (!accounts.ok) return accounts;
    const type = parsed.value.type;
    return ok(
      accounts.value.filter((a) => type === undefined || a.type === type).map(toAccountDto),
    );
  }
}
