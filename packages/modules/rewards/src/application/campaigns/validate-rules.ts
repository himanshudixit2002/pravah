import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { checkRuleSet, requiredFeatures, stagesOf } from '../../domain/rules/validate';
import { PERMISSIONS } from '../../domain/types';
import { ValidateRulesInputSchema, type ValidateRulesInput, type ValidateRulesOutput } from '../../contracts/rules';
import { requireAnyPermission } from '../access';
import { type RewardsDeps } from '../deps';
import { parseInput } from '../validate';

/**
 * The builder's live check: every problem with its JSON path, plus the plan features and stages the
 * rules need (so the UI can prompt an upgrade before the business saves).
 */
export class ValidateRulesUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'registries'>) {}

  async execute(input: ValidateRulesInput, ctx: ActorContext): AsyncResult<ValidateRulesOutput> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignManage, PERMISSIONS.campaignView]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ValidateRulesInputSchema, input);
    if (!parsed.ok) return parsed;
    const checked = checkRuleSet(parsed.value.rules, this.deps.registries);
    const ruleSet = checked.ruleSet;
    return Promise.resolve(
      ok({
        valid: ruleSet !== null,
        issues: [...checked.issues],
        features: ruleSet === null ? [] : [...requiredFeatures(ruleSet, this.deps.registries)],
        stages: ruleSet === null ? [] : [...stagesOf(ruleSet, this.deps.registries)],
      }),
    );
  }
}
