import {
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
} from '@pravah/kernel';
import { type CampaignId, type InvoiceId } from '../domain/ids';
import { computeInvoicePoints, multiplierBonus } from '../domain/loyalty/earn';
import { LEDGER_SOURCES } from '../domain/loyalty/ledger';
import { type LoyaltyProgramProps } from '../domain/loyalty/program';
import { findTier } from '../domain/loyalty/tiers';
import { type LedgerWrite } from '../domain/ports';
import { addMonths } from '../domain/validation';
import { type EngagementDeps } from './deps';
import { publishFrom } from './events';
import { withRetries } from './validate';

export interface InvoiceEarnFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
  readonly grandTotal: Money;
  readonly issuedAt: Date;
}

export interface RewardPointsFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly campaignId: CampaignId;
  /** The `RewardGranted` event id: one credit per grant, however often it is delivered. */
  readonly grantRef: string;
  readonly points: number;
  readonly sourceInvoiceId: InvoiceId | null;
  readonly at: Date;
}

export interface MultiplierFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly campaignId: CampaignId;
  readonly invoiceId: InvoiceId;
  readonly multiplierBp: number;
  readonly grantRef: string;
}

type EarnDeps = Pick<EngagementDeps, 'programs' | 'accounts' | 'publisher' | 'ids' | 'config'>;

function expiryOf(program: LoyaltyProgramProps, from: Date): Date | null {
  return program.expiryMonths === null ? null : addMonths(from, program.expiryMonths);
}

/**
 * EarnPoints: the loyalty program's own rules for issued invoices (points per rupee and per visit, the
 * tier multiplier, a campaign's invoice multiplier) and the points rewards campaigns grant. Called by
 * the `InvoiceIssued` and `RewardGranted` handlers; every credit is idempotent on its source and the
 * unit of work re-evaluates the tier (`EvaluateTier`, `LoyaltyTierChanged`).
 */
export class EarnPointsUseCase {
  constructor(private readonly deps: EarnDeps) {}

  async forInvoice(fact: InvoiceEarnFact, ctx: ActorContext): AsyncResult<LedgerWrite | null> {
    const program = await this.deps.programs.find(fact.organizationId);
    if (!program.ok) return program;
    if (!program.value?.isActive) return ok(null);
    const active = program.value;
    const written = await withRetries(
      this.deps.config.writeRetries,
      (e: DomainError) => e.code === 'CONFLICT',
      async (): AsyncResult<LedgerWrite | null> => {
        const account = await this.deps.accounts.find(fact.organizationId, fact.customerId);
        if (!account.ok) return account;
        const multiplier = await this.deps.accounts.invoiceMultiplier(
          fact.organizationId,
          fact.invoiceId,
        );
        if (!multiplier.ok) return multiplier;
        const tier = findTier(active.tiers, account.value?.tierKey ?? null);
        const breakdown = computeInvoicePoints(active, fact.grandTotal, tier, multiplier.value);
        if (breakdown.total === 0) return ok(null);
        return this.deps.accounts.earn({
          organizationId: fact.organizationId,
          customerId: fact.customerId,
          entryId: this.deps.ids.next<'LedgerEntryId'>(),
          points: breakdown.total,
          sourceType: LEDGER_SOURCES.invoice,
          sourceId: fact.invoiceId,
          sourceInvoiceId: fact.invoiceId,
          campaignId: null,
          expiresAt: expiryOf(active, fact.issuedAt),
          details: { ...breakdown },
          expectedMultiplierBp: multiplier.value,
          now: ctx.clock.now(),
        });
      },
    );
    if (!written.ok || written.value === null) return written;
    await publishFrom(this.deps, ctx, [written.value.account]);
    return written;
  }

  async forReward(fact: RewardPointsFact, ctx: ActorContext): AsyncResult<LedgerWrite | null> {
    if (!Number.isInteger(fact.points) || fact.points <= 0) return ok(null);
    const program = await this.deps.programs.find(fact.organizationId);
    if (!program.ok) return program;
    if (!program.value?.isActive) return ok(null);
    const written = await this.deps.accounts.earn({
      organizationId: fact.organizationId,
      customerId: fact.customerId,
      entryId: this.deps.ids.next<'LedgerEntryId'>(),
      points: fact.points,
      sourceType: LEDGER_SOURCES.reward,
      sourceId: fact.grantRef,
      sourceInvoiceId: fact.sourceInvoiceId,
      campaignId: fact.campaignId,
      expiresAt: expiryOf(program.value, fact.at),
      details: { campaignId: fact.campaignId },
      now: ctx.clock.now(),
    });
    if (!written.ok) return written;
    await publishFrom(this.deps, ctx, [written.value.account]);
    return written;
  }

  /**
   * A campaign multiplied an invoice's points. Recorded first; when the invoice already earned, the
   * difference to the largest multiplier is credited as a bonus (multipliers do not stack).
   */
  async applyMultiplier(fact: MultiplierFact, ctx: ActorContext): AsyncResult<LedgerWrite | null> {
    const recorded = await this.deps.accounts.addMultiplier(
      fact.organizationId,
      fact.customerId,
      fact.invoiceId,
      fact.multiplierBp,
      fact.grantRef,
    );
    if (!recorded.ok) return recorded;
    if (!recorded.value.inserted) return ok(null);
    const base = await this.deps.accounts.invoiceEarnEntry(fact.organizationId, fact.invoiceId);
    if (!base.ok) return base;
    if (base.value === null) return ok(null);
    const tiered = base.value.details.tieredPoints;
    if (typeof tiered !== 'number') return ok(null);
    const applied = await this.deps.accounts.appliedMultiplier(fact.organizationId, fact.invoiceId);
    if (!applied.ok) return applied;
    const bonus = multiplierBonus(tiered, applied.value, recorded.value.maxBp);
    if (bonus <= 0) return ok(null);
    const written = await this.deps.accounts.earn({
      organizationId: fact.organizationId,
      customerId: base.value.customerId,
      entryId: this.deps.ids.next<'LedgerEntryId'>(),
      points: bonus,
      sourceType: LEDGER_SOURCES.invoiceMultiplier,
      sourceId: fact.grantRef,
      sourceInvoiceId: fact.invoiceId,
      campaignId: fact.campaignId,
      expiresAt: base.value.expiresAt,
      details: {
        multiplierBp: recorded.value.maxBp,
        previousMultiplierBp: applied.value,
        tieredPoints: tiered,
      },
      now: ctx.clock.now(),
    });
    if (!written.ok) return written;
    await publishFrom(this.deps, ctx, [written.value.account]);
    return written;
  }
}
