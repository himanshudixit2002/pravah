import { asId, ensureFeature, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { createCodeJob } from '../../domain/code-job';
import { RewardsErrors } from '../../domain/errors';
import { stagesOf } from '../../domain/rules/validate';
import { PERMISSIONS } from '../../domain/types';
import {
  CodeJobRefInputSchema,
  StartCodeGenerationInputSchema,
  type CodeJobDto,
  type CodeJobRefInput,
  type StartCodeGenerationInput,
} from '../../contracts/codes';
import { metaOf, requireAnyPermission, requireMember } from '../access';
import { loadCampaign } from '../campaigns/support';
import { type RewardsDeps } from '../deps';
import { toCodeJobDto } from '../dto';
import { moneyFrom, parseInput } from '../validate';

/**
 * Queues a bulk code job (up to 100,000 codes): unassigned single-use vouchers (`generated`) or
 * single-use coupons for a campaign. `RunCodeGeneration` mints them in chunks and exports a CSV.
 */
export class StartCodeGenerationUseCase {
  constructor(
    private readonly deps: Pick<RewardsDeps, 'codeJobs' | 'campaigns' | 'entitlements' | 'registries' | 'ids' | 'config'>,
  ) {}

  async execute(input: StartCodeGenerationInput, ctx: ActorContext): AsyncResult<CodeJobDto> {
    const orgId = requireMember(ctx, PERMISSIONS.campaignManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(StartCodeGenerationInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, v.campaignId);
    if (!campaign.ok) return campaign;
    const features = v.kind === 'coupon' ? ['coupons' as const] : v.giftId ? ['vouchers' as const, 'gifts' as const] : ['vouchers' as const];
    for (const feature of features) {
      const allowed = await ensureFeature(this.deps.entitlements, orgId.value, feature);
      if (!allowed.ok) return allowed;
    }
    if (v.kind === 'coupon' && !stagesOf(campaign.value.rules, this.deps.registries).includes('checkout')) {
      return err(RewardsErrors.CodeInvalid({ reason: 'the campaign has no checkout discount for coupons' }));
    }
    const value = v.voucherValue === null ? null : moneyFrom(v.voucherValue, this.deps.config.currency, 'voucherValue');
    if (value !== null && !value.ok) return value;
    const job = createCodeJob({
      id: this.deps.ids.next<'CodeJobId'>(),
      organizationId: orgId.value,
      campaignId: campaign.value.id,
      kind: v.kind,
      count: v.count,
      spec: { prefix: v.prefix, length: v.length ?? this.deps.config.codeLength },
      voucherValue: value?.value ?? null,
      giftId: v.giftId,
      tierKey: v.tierKey,
      expiresAt: v.expiresAt === null ? null : new Date(v.expiresAt),
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!job.ok) return job;
    const saved = await this.deps.codeJobs.insert(job.value, metaOf(ctx));
    return saved.ok ? ok(toCodeJobDto(saved.value)) : saved;
  }
}

export class GetCodeJobQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'codeJobs'>) {}

  async execute(input: CodeJobRefInput, ctx: ActorContext): AsyncResult<CodeJobDto> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignManage, PERMISSIONS.campaignView]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CodeJobRefInputSchema, input);
    if (!parsed.ok) return parsed;
    const job = await this.deps.codeJobs.findById(orgId.value, asId(parsed.value.jobId));
    if (!job.ok) return job;
    return job.value === null ? err(RewardsErrors.CodeJobNotFound({ jobId: parsed.value.jobId })) : ok(toCodeJobDto(job.value));
  }
}
