import {
  asId,
  err,
  normalizePageRequest,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import {
  ListLedgerInputSchema,
  LoyaltySummaryInputSchema,
  type LedgerEntryDto,
  type ListLedgerInput,
  type LoyaltyProgramDto,
  type LoyaltySummaryDto,
  type LoyaltySummaryInput,
} from '../../contracts/loyalty';
import { EngagementErrors } from '../../domain/errors';
import { expiringSoon, type PointsLot } from '../../domain/loyalty/lots';
import { type LoyaltyProgramProps, type LoyaltyTierDefinition } from '../../domain/loyalty/program';
import { tierProgress } from '../../domain/loyalty/tiers';
import { addDays } from '../../domain/validation';
import { memberOrSelf, PERMISSIONS } from '../access';
import { type EngagementDeps } from '../deps';
import { pageDto, toLedgerEntryDto, toLoyaltyProgramDto } from '../dto';
import { parseInput } from '../validate';

const EXPIRY_WINDOW_DAYS = 30;

interface SummaryFacts {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly balance: number;
  readonly lifetimePoints: number;
  readonly tierKey: string | null;
  readonly lots: readonly PointsLot[];
}

function summarize(
  facts: SummaryFacts,
  tiers: readonly LoyaltyTierDefinition[],
  program: Pick<LoyaltyProgramProps, 'redeemValuePerPoint' | 'isActive'>,
  now: Date,
): LoyaltySummaryDto {
  const progress = tierProgress(tiers, facts.lifetimePoints, facts.tierKey);
  return {
    organizationId: facts.organizationId,
    customerId: facts.customerId,
    balance: facts.balance,
    balanceValue: program.redeemValuePerPoint
      .multiplyRational(BigInt(Math.max(facts.balance, 0)), 1n)
      .toJSON(),
    lifetimePoints: facts.lifetimePoints,
    tier: progress.current ? { ...progress.current, perks: [...progress.current.perks] } : null,
    nextTier: progress.next ? { ...progress.next, perks: [...progress.next.perks] } : null,
    pointsToNextTier: progress.pointsToNext,
    progressBp: progress.progressBp,
    expiringSoon: expiringSoon(facts.lots, now, addDays(now, EXPIRY_WINDOW_DAYS)).map((l) => ({
      points: l.remaining,
      expiresAt: (l.expiresAt ?? now).toISOString(),
    })),
    programActive: program.isActive,
  };
}

/**
 * GetLoyaltySummary: a customer's points with one business — balance and its value, tier, progress to
 * the next tier, points expiring in the next 30 days. The customer asks for their own; a member with
 * `customer.view` for any customer.
 */
export class GetLoyaltySummaryQuery {
  constructor(
    private readonly deps: Pick<
      EngagementDeps,
      'readModel' | 'programs' | 'accounts' | 'customers'
    >,
  ) {}

  async execute(input: LoyaltySummaryInput, ctx: ActorContext): AsyncResult<LoyaltySummaryDto> {
    const parsed = parseInput(LoyaltySummaryInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = asId<'OrganizationId'>(parsed.value.organizationId);
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.customerView,
      parsed.value.customerId === undefined ? undefined : asId(parsed.value.customerId),
    );
    if (!who.ok) return who;
    const now = ctx.clock.now();
    if (!who.value.asMember && ctx.actorId !== null) {
      const mine = await this.deps.readModel.myLoyalty(ctx.actorId, organizationId);
      if (!mine.ok) return mine;
      if (mine.value === null) return err(EngagementErrors.LoyaltyNotConfigured());
      return ok(summarize(mine.value, mine.value.tiers, mine.value, now));
    }
    const program = await this.deps.programs.find(organizationId);
    if (!program.ok) return program;
    if (program.value === null) return err(EngagementErrors.LoyaltyNotConfigured());
    const account = await this.deps.accounts.find(organizationId, who.value.customerId);
    if (!account.ok) return account;
    const a = account.value;
    return ok(
      summarize(
        {
          organizationId,
          customerId: who.value.customerId,
          balance: a?.balance ?? 0,
          lifetimePoints: a?.lifetimePoints ?? 0,
          tierKey: a?.tierKey ?? null,
          lots: a?.lots ?? [],
        },
        program.value.tiers,
        program.value,
        now,
      ),
    );
  }
}

/** The loyalty program of the current organization (any member). */
export class GetLoyaltyProgramQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'programs'>) {}

  async execute(_input: Record<string, never>, ctx: ActorContext): AsyncResult<LoyaltyProgramDto> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const program = await this.deps.programs.find(orgId.value);
    if (!program.ok) return program;
    if (program.value === null) return err(EngagementErrors.LoyaltyNotConfigured());
    return ok(toLoyaltyProgramDto(program.value));
  }
}

/** A customer's immutable points ledger, newest first (member with `customer.view`, or the customer). */
export class ListPointsLedgerQuery {
  constructor(private readonly deps: Pick<EngagementDeps, 'accounts' | 'customers'>) {}

  async execute(
    input: ListLedgerInput & { readonly organizationId?: string | undefined },
    ctx: ActorContext,
  ): AsyncResult<PageDto<LedgerEntryDto>> {
    const parsed = parseInput(ListLedgerInputSchema, input);
    if (!parsed.ok) return parsed;
    const organizationId = (input.organizationId ?? ctx.organizationId) as OrganizationId | null;
    if (organizationId === null) return err(EngagementErrors.LoyaltyNotConfigured());
    const who = await memberOrSelf(
      this.deps,
      ctx,
      organizationId,
      PERMISSIONS.customerView,
      asId(parsed.value.customerId),
    );
    if (!who.ok) return who;
    const page = await this.deps.accounts.ledger({
      organizationId,
      customerId: who.value.customerId,
      page: normalizePageRequest(parsed.value),
    });
    if (!page.ok) return page;
    return ok(pageDto(page.value, toLedgerEntryDto));
  }
}
