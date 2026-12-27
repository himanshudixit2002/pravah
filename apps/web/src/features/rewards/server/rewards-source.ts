import 'server-only';
import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type BuilderCatalog } from '@/features/campaigns/builder/model/catalog';
import {
  type CampaignDto,
  type CampaignRefInput,
  type CampaignTransitionInput,
  type ClaimDto,
  type CodeJobDto,
  type CodeJobRefInput,
  type CouponDto,
  type CreateCampaignInput,
  type CreateCouponInput,
  type ListCampaignsInput,
  type ListClaimsInput,
  type ListCouponsInput,
  type ListVouchersInput,
  type Page,
  type ReviewClaimDto,
  type ReviewClaimInput,
  type RevokeVoucherInput,
  type SetCouponStatusInput,
  type SimulateCampaignInput,
  type SimulationDto,
  type StartCodeGenerationInput,
  type TemplateDto,
  type UpdateCampaignInput,
  type ValidateRulesOutput,
  type VoucherDto,
} from '../model/contracts';

/** A use case or query as the rewards module exposes it: `execute(input, ctx)` → `Result`. */
export interface Operation<TInput, TOutput> {
  execute(input: TInput, ctx: ActorContext): AsyncResult<TOutput>;
}

/**
 * Everything the growth screens ask of the rewards module, by the names of its use cases and
 * queries (`docs/modules/_briefs/rewards.md`). Pages, loaders and Server Actions depend on this
 * interface only, so connecting the module changes `getRewardsSource` and nothing else.
 */
export interface RewardsSource {
  readonly listCampaigns: Operation<ListCampaignsInput, Page<CampaignDto>>;
  readonly getCampaign: Operation<CampaignRefInput, CampaignDto>;
  readonly listTemplates: Operation<Record<string, never>, readonly TemplateDto[]>;
  readonly validateRules: Operation<{ readonly rules: unknown }, ValidateRulesOutput>;
  readonly createCampaign: Operation<CreateCampaignInput, CampaignDto>;
  readonly updateCampaign: Operation<UpdateCampaignInput, CampaignDto>;
  readonly activateCampaign: Operation<CampaignTransitionInput, CampaignDto>;
  readonly pauseCampaign: Operation<CampaignTransitionInput, CampaignDto>;
  readonly resumeCampaign: Operation<CampaignTransitionInput, CampaignDto>;
  readonly endCampaign: Operation<CampaignTransitionInput, CampaignDto>;
  readonly archiveCampaign: Operation<CampaignTransitionInput, CampaignDto>;
  readonly simulateCampaign: Operation<SimulateCampaignInput, SimulationDto>;
  readonly listVouchers: Operation<ListVouchersInput, Page<VoucherDto>>;
  /**
   * Revokes one voucher by hand. Optional: the rewards module revokes vouchers on clawback only
   * (no manual use case yet), so the vouchers table offers "revoke" only when this exists.
   */
  readonly revokeVoucher?: Operation<RevokeVoucherInput, VoucherDto> | undefined;
  readonly listCoupons: Operation<ListCouponsInput, Page<CouponDto>>;
  readonly createCoupon: Operation<CreateCouponInput, CouponDto>;
  readonly setCouponStatus: Operation<SetCouponStatusInput, CouponDto>;
  readonly startCodeGeneration: Operation<StartCodeGenerationInput, CodeJobDto>;
  readonly getCodeJob: Operation<CodeJobRefInput, CodeJobDto>;
  readonly listClaimsQueue: Operation<ListClaimsInput, Page<ReviewClaimDto>>;
  readonly reviewClaim: Operation<ReviewClaimInput, ClaimDto>;
  /** The DSL vocabulary for the builder, read from the module's strategy registries. */
  readonly builderCatalog: () => BuilderCatalog;
}

/**
 * The rewards module for this request, or `null` while it is not connected: `@pravah/rewards` is
 * still being built and its entry point exports no use cases, Supabase adapters or factory yet, and
 * the composition root wires it in item 16. Until then every rewards screen renders its "not
 * connected" state (`ModulePending`) instead of inventing data. Wiring: build the module on the
 * member's session client with the container's entitlements, clock and ids, map its `useCases` and
 * `queries` onto this interface and its registries onto `builderCatalog` (see
 * `apps/web/SHELL_REQUESTS.md`, growth #1).
 */
export async function getRewardsSource(): Promise<RewardsSource | null> {
  return Promise.resolve(null);
}
