import { ensureFeature, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ConfigureLoyaltyInputSchema,
  type ConfigureLoyaltyInput,
  type LoyaltyProgramDto,
} from '../contracts/loyalty';
import { configureProgram } from '../domain/loyalty/program';
import { checkVersion, memberOrganization, PERMISSIONS } from './access';
import { type EngagementDeps } from './deps';
import { toLoyaltyProgramDto } from './dto';
import { moneyOf, parseInput } from './validate';

/**
 * The business's loyalty program (`loyalty.manage`, feature `loyalty`): earn rate per rupee and per
 * visit, point value at redemption, tiers with thresholds and perks, expiry, void policy and the
 * referral settings. Enabling referrals also needs the `referrals` feature.
 */
export class ConfigureLoyaltyUseCase {
  constructor(private readonly deps: Pick<EngagementDeps, 'programs' | 'entitlements'>) {}

  async execute(input: ConfigureLoyaltyInput, ctx: ActorContext): AsyncResult<LoyaltyProgramDto> {
    const orgId = memberOrganization(ctx, PERMISSIONS.loyaltyManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ConfigureLoyaltyInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'loyalty');
    if (!feature.ok) return feature;
    if (p.referral.enabled) {
      const referrals = await ensureFeature(this.deps.entitlements, orgId.value, 'referrals');
      if (!referrals.ok) return referrals;
    }
    const minSpend = moneyOf(p.minSpend, 'minSpend');
    if (!minSpend.ok) return minSpend;
    const pointValue = moneyOf(p.redeemValuePerPoint, 'redeemValuePerPoint');
    if (!pointValue.ok) return pointValue;
    const minInvoice = moneyOf(p.referral.minQualifyingInvoice, 'referral.minQualifyingInvoice');
    if (!minInvoice.ok) return minInvoice;
    const existing = await this.deps.programs.find(orgId.value);
    if (!existing.ok) return existing;
    const previousVersion = existing.value?.version ?? 0;
    const version = checkVersion(previousVersion, p.expectedVersion, 'loyalty_program');
    if (!version.ok) return version;
    const program = configureProgram(
      {
        organizationId: orgId.value,
        earnRateBp: p.earnRateBp,
        visitPoints: p.visitPoints,
        minSpend: minSpend.value,
        redeemValuePerPoint: pointValue.value,
        minRedeemPoints: p.minRedeemPoints,
        tiers: p.tiers,
        expiryMonths: p.expiryMonths,
        voidPolicy: p.voidPolicy,
        referral: { ...p.referral, minQualifyingInvoice: minInvoice.value },
        isActive: p.isActive,
      },
      previousVersion,
    );
    if (!program.ok) return program;
    const saved = await this.deps.programs.save(program.value, previousVersion);
    if (!saved.ok) return saved;
    return ok(toLoyaltyProgramDto(saved.value));
  }
}
