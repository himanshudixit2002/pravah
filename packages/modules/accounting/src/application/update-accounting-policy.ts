import { Money, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validatePolicy } from '../domain/settings';
import {
  UpdateAccountingPolicyInputSchema,
  type AccountingSettingsDto,
  type UpdateAccountingPolicyInput,
} from '../contracts/settings';
import { PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toSettingsDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<AccountingDeps, 'settings' | 'entitlements'>;

/**
 * Sets the accounting policy (`organization.manage`): whether manual journals need a second person,
 * and the value of one loyalty point for the liability model of ADR-0012. Optimistic on the policy
 * version (0 for the first save).
 */
export class UpdateAccountingPolicyUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: UpdateAccountingPolicyInput,
    ctx: ActorContext,
  ): AsyncResult<AccountingSettingsDto> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.settings, null);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateAccountingPolicyInputSchema, input);
    if (!parsed.ok) return parsed;
    const current = await this.deps.settings.get(orgId.value);
    if (!current.ok) return current;
    const policy = validatePolicy(
      {
        requireJournalApproval: parsed.value.requireJournalApproval,
        loyaltyPointValue: Money.fromJSON(parsed.value.loyaltyPointValue),
      },
      current.value.currency,
    );
    if (!policy.ok) return policy;
    const saved = await this.deps.settings.savePolicy(
      orgId.value,
      policy.value,
      parsed.value.expectedVersion,
    );
    if (!saved.ok) return saved;
    return ok(toSettingsDto(orgId.value, saved.value));
  }
}
