import {
  err,
  ok,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { EngagementErrors } from '../errors';
import { type CampaignId, type InvoiceId, type LedgerEntryId } from '../ids';
import { EventCollector, isoString, pendingEvent, type PendingEvent } from '../pending-event';
import { LEDGER_SOURCES, type LedgerKind, type PointsLedgerEntry } from './ledger';
import { consume, expiredLots, fifoOrder, remainingTotal, type PointsLot } from './lots';
import { type LoyaltyTierDefinition, type VoidPolicy } from './program';
import { evaluateTier, findTier } from './tiers';

export type TierChangeReason = 'points' | 'reward' | 'manual';

/** A customer's points with one business: balance, lifetime points, tier and the lots behind them. */
export interface LoyaltyAccountProps {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly balance: number;
  /** Points ever earned (less reversals); drives tiers. */
  readonly lifetimePoints: number;
  readonly tierKey: string | null;
  readonly tierSince: Date | null;
  /** Lowest tier a reward granted; points-based evaluation never drops below it. */
  readonly tierFloorKey: string | null;
  readonly lots: readonly PointsLot[];
  /** Set when a customer merge folded this account into the survivor's (ADR-0075). */
  readonly mergedIntoCustomerId: CustomerId | null;
  readonly version: number;
  readonly updatedAt: Date;
}

export interface CreditInput {
  readonly entryId: LedgerEntryId;
  readonly kind: Extract<LedgerKind, 'earn' | 'adjust'>;
  readonly points: number;
  readonly sourceType: string;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: InvoiceId | null;
  readonly campaignId?: CampaignId | null | undefined;
  readonly expiresAt: Date | null;
  readonly details?: Readonly<Record<string, unknown>> | undefined;
  readonly now: Date;
}

export interface RedeemInput {
  readonly entryId: LedgerEntryId;
  readonly points: number;
  readonly minRedeemPoints: number;
  readonly value: Money;
  readonly invoiceId: InvoiceId | null;
  readonly reference: string | null;
  readonly now: Date;
}

export interface ReverseInput {
  readonly entryId: LedgerEntryId;
  readonly points: number;
  /** The lot created by the credit being reversed. */
  readonly lotId: LedgerEntryId | null;
  readonly policy: VoidPolicy;
  readonly sourceInvoiceId: InvoiceId | null;
  /** Set when a campaign revoked its reward (`RewardRevoked`), otherwise an invoice void. */
  readonly campaignId?: CampaignId | null | undefined;
  readonly now: Date;
}

function positiveInt(n: number): boolean {
  return Number.isInteger(n) && n > 0;
}

export class LoyaltyAccount {
  private readonly events = new EventCollector();

  private constructor(private props: LoyaltyAccountProps) {}

  static open(organizationId: OrganizationId, customerId: CustomerId, now: Date): LoyaltyAccount {
    return new LoyaltyAccount({
      organizationId,
      customerId,
      balance: 0,
      lifetimePoints: 0,
      tierKey: null,
      tierSince: null,
      tierFloorKey: null,
      lots: [],
      mergedIntoCustomerId: null,
      version: 0,
      updatedAt: now,
    });
  }

  static rehydrate(props: LoyaltyAccountProps): LoyaltyAccount {
    return new LoyaltyAccount(props);
  }

  get customerId(): CustomerId {
    return this.props.customerId;
  }

  get balance(): number {
    return this.props.balance;
  }

  get lifetimePoints(): number {
    return this.props.lifetimePoints;
  }

  get tierKey(): string | null {
    return this.props.tierKey;
  }

  get lots(): readonly PointsLot[] {
    return this.props.lots;
  }

  get version(): number {
    return this.props.version;
  }

  private entry(
    id: LedgerEntryId,
    kind: LedgerKind,
    delta: number,
    fields: Partial<Omit<PointsLedgerEntry, 'id' | 'kind' | 'delta' | 'balanceAfter'>> & {
      readonly sourceType: string;
      readonly at: Date;
    },
  ): PointsLedgerEntry {
    const balanceAfter = this.props.balance + delta;
    this.props = { ...this.props, balance: balanceAfter, updatedAt: fields.at };
    return {
      id,
      organizationId: this.props.organizationId,
      customerId: this.props.customerId,
      delta,
      balanceAfter,
      kind,
      sourceType: fields.sourceType,
      sourceId: fields.sourceId ?? null,
      sourceInvoiceId: fields.sourceInvoiceId ?? null,
      campaignId: fields.campaignId ?? null,
      lotId: fields.lotId ?? null,
      expiresAt: fields.expiresAt ?? null,
      details: fields.details ?? {},
      at: fields.at,
    };
  }

  /** Adds a lot for a credit; while the balance is negative the credit first repays the deficit. */
  private addLot(id: LedgerEntryId, points: number, expiresAt: Date | null, at: Date): void {
    const deficit = Math.max(-this.props.balance, 0);
    const remaining = Math.max(points - deficit, 0);
    this.props = {
      ...this.props,
      lots: [...this.props.lots, { id, points, remaining, expiresAt, createdAt: at }],
    };
  }

  /** Earned (or manually added) points; emits `PointsEarned` for `earn`. */
  credit(input: CreditInput): Result<PointsLedgerEntry, DomainError> {
    if (!positiveInt(input.points)) {
      return err(
        EngagementErrors.LoyaltyProgramInvalid({ reason: 'points must be a positive integer' }),
      );
    }
    this.addLot(input.entryId, input.points, input.expiresAt, input.now);
    const entry = this.entry(input.entryId, input.kind, input.points, {
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceInvoiceId: input.sourceInvoiceId,
      campaignId: input.campaignId ?? null,
      expiresAt: input.expiresAt,
      details: input.details ?? {},
      at: input.now,
    });
    this.props = { ...this.props, lifetimePoints: this.props.lifetimePoints + input.points };
    if (input.kind === 'earn') {
      this.events.record(
        pendingEvent('PointsEarned', {
          organizationId: this.props.organizationId,
          customerId: this.props.customerId,
          entryId: entry.id,
          points: input.points,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          balance: entry.balanceAfter,
          expiresAt: input.expiresAt ? isoString(input.expiresAt) : null,
        }),
      );
    }
    return ok(entry);
  }

  /** Spends points (soonest-expiring first); emits `PointsRedeemed` with their value. */
  redeem(input: RedeemInput): Result<PointsLedgerEntry, DomainError> {
    if (!positiveInt(input.points)) {
      return err(
        EngagementErrors.PointsBelowMinimum({ minimum: Math.max(input.minRedeemPoints, 1) }),
      );
    }
    if (input.points < input.minRedeemPoints) {
      return err(EngagementErrors.PointsBelowMinimum({ minimum: input.minRedeemPoints }));
    }
    if (input.points > this.props.balance) {
      return err(
        EngagementErrors.PointsInsufficient({
          balance: this.props.balance,
          requested: input.points,
        }),
      );
    }
    const spent = consume(this.props.lots, input.points);
    this.props = { ...this.props, lots: spent.lots };
    const entry = this.entry(input.entryId, 'redeem', -input.points, {
      sourceType: LEDGER_SOURCES.redemption,
      sourceId: input.reference,
      sourceInvoiceId: input.invoiceId,
      details: { value: input.value.toJSON(), lots: spent.consumed },
      at: input.now,
    });
    this.events.record(
      pendingEvent('PointsRedeemed', {
        organizationId: this.props.organizationId,
        customerId: this.props.customerId,
        entryId: entry.id,
        points: input.points,
        value: input.value.toJSON(),
        invoiceId: input.invoiceId,
        balance: entry.balanceAfter,
      }),
    );
    return ok(entry);
  }

  /**
   * Takes back points of a voided invoice per the void policy: `reverse_full` may leave a negative
   * balance (repaid by later earnings), `reverse_available` stops at zero, `keep` does nothing.
   */
  reverse(input: ReverseInput): Result<PointsLedgerEntry | null, DomainError> {
    if (input.policy === 'keep' || input.points <= 0) return ok(null);
    const amount =
      input.policy === 'reverse_available'
        ? Math.min(input.points, Math.max(this.props.balance, 0))
        : input.points;
    if (amount === 0) return ok(null);
    const taken = consume(this.props.lots, amount, input.lotId);
    this.props = {
      ...this.props,
      lots: taken.lots,
      lifetimePoints: Math.max(this.props.lifetimePoints - amount, 0),
    };
    const campaignId = input.campaignId ?? null;
    const entry = this.entry(input.entryId, 'reverse', -amount, {
      sourceType: campaignId === null ? LEDGER_SOURCES.invoice : LEDGER_SOURCES.reward,
      sourceId: input.sourceInvoiceId,
      sourceInvoiceId: input.sourceInvoiceId,
      campaignId,
      lotId: input.lotId,
      details: { requested: input.points, policy: input.policy, lots: taken.consumed },
      at: input.now,
    });
    this.events.record(
      pendingEvent('PointsReversed', {
        organizationId: this.props.organizationId,
        customerId: this.props.customerId,
        entryId: entry.id,
        points: amount,
        invoiceId: input.sourceInvoiceId,
        balance: entry.balanceAfter,
      }),
    );
    return ok(entry);
  }

  /** One `expire` entry per lot whose expiry passed; emits `PointsExpired` for each. */
  expire(now: Date, nextId: () => LedgerEntryId): PointsLedgerEntry[] {
    const entries: PointsLedgerEntry[] = [];
    for (const lot of expiredLots(this.props.lots, now)) {
      const points = lot.remaining;
      this.props = {
        ...this.props,
        lots: this.props.lots.map((l) => (l.id === lot.id ? { ...l, remaining: 0 } : l)),
      };
      const entry = this.entry(nextId(), 'expire', -points, {
        sourceType: LEDGER_SOURCES.lot,
        sourceId: lot.id,
        lotId: lot.id,
        details: { expiredAt: lot.expiresAt ? isoString(lot.expiresAt) : null },
        at: now,
      });
      entries.push(entry);
      this.events.record(
        pendingEvent('PointsExpired', {
          organizationId: this.props.organizationId,
          customerId: this.props.customerId,
          entryId: entry.id,
          points,
          balance: entry.balanceAfter,
        }),
      );
    }
    return entries;
  }

  /** Re-evaluates the tier; emits `LoyaltyTierChanged` when it moves. */
  applyTier(tiers: readonly LoyaltyTierDefinition[], reason: TierChangeReason, now: Date): boolean {
    const next = evaluateTier(tiers, this.props.lifetimePoints, this.props.tierFloorKey);
    if (next === this.props.tierKey || next === null) return false;
    const from = this.props.tierKey;
    this.props = { ...this.props, tierKey: next, tierSince: now, updatedAt: now };
    this.events.record(
      pendingEvent('LoyaltyTierChanged', {
        organizationId: this.props.organizationId,
        customerId: this.props.customerId,
        fromTierKey: from,
        toTierKey: next,
        reason,
      }),
    );
    return true;
  }

  /** A campaign's `tier_upgrade` reward: sets a floor at `key` (never lowers an existing floor). */
  upgradeTier(
    key: string,
    tiers: readonly LoyaltyTierDefinition[],
    now: Date,
  ): Result<boolean, DomainError> {
    const target = findTier(tiers, key);
    if (!target) return err(EngagementErrors.TierUnknown({ tierKey: key }));
    const floor = findTier(tiers, this.props.tierFloorKey);
    if (floor === null || target.threshold > floor.threshold) {
      this.props = { ...this.props, tierFloorKey: key };
    }
    return ok(this.applyTier(tiers, 'reward', now));
  }

  /**
   * Folds a merged-away customer's account into this one (ADR-0075): a `transfer` out on the loser and
   * in on the survivor, the loser's lots (with their expiry) move across, lifetime points add up, the
   * higher reward floor wins, and the tier is re-evaluated. Lots are then trimmed so their remaining
   * points match a balance a deficit may have reduced.
   */
  absorb(
    loser: LoyaltyAccount,
    ids: { readonly out: LedgerEntryId; readonly in: LedgerEntryId },
    tiers: readonly LoyaltyTierDefinition[],
    now: Date,
  ): { readonly out: PointsLedgerEntry | null; readonly in: PointsLedgerEntry | null } {
    const moved = loser.props.balance;
    const movedLots = loser.props.lots.filter((l) => l.remaining > 0);
    const out =
      moved === 0
        ? null
        : loser.entry(ids.out, 'transfer', -moved, {
            sourceType: LEDGER_SOURCES.merge,
            sourceId: this.props.customerId,
            details: { toCustomerId: this.props.customerId },
            at: now,
          });
    loser.props = { ...loser.props, lots: [], mergedIntoCustomerId: this.props.customerId };
    const incoming =
      moved === 0
        ? null
        : this.entry(ids.in, 'transfer', moved, {
            sourceType: LEDGER_SOURCES.merge,
            sourceId: loser.props.customerId,
            details: { fromCustomerId: loser.props.customerId },
            at: now,
          });
    const floors = [
      findTier(tiers, this.props.tierFloorKey),
      findTier(tiers, loser.props.tierFloorKey),
    ]
      .filter((t): t is LoyaltyTierDefinition => t !== null)
      .sort((a, b) => b.threshold - a.threshold);
    this.props = {
      ...this.props,
      lots: [...this.props.lots, ...movedLots],
      lifetimePoints: this.props.lifetimePoints + loser.props.lifetimePoints,
      tierFloorKey: floors[0]?.key ?? null,
    };
    const excess = remainingTotal(this.props.lots) - Math.max(this.props.balance, 0);
    if (excess > 0) this.props = { ...this.props, lots: consume(this.props.lots, excess).lots };
    this.applyTier(tiers, 'points', now);
    return { out, in: incoming };
  }

  /** Lots still holding points, in spend order (for the summary and the stores). */
  liveLots(): PointsLot[] {
    return fifoOrder(this.props.lots.filter((l) => l.remaining > 0));
  }

  pullEvents(): PendingEvent[] {
    return this.events.pull();
  }

  snapshot(): LoyaltyAccountProps {
    return { ...this.props, lots: [...this.props.lots] };
  }
}
