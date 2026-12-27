import { Money, asId } from '@pravah/kernel';
import { z } from 'zod';
import { type Draw, type DrawProps, type DrawResultRow } from '../../domain/draw/draw';
import { DRAW_MODES, DRAW_STATUSES, ENTROPY_SOURCES } from '../../domain/draw/draw-status';
import {
  ENTRY_SOURCES,
  ENTRY_STATUSES,
  INELIGIBLE_REASONS,
  type DrawEntryProps,
} from '../../domain/draw/entry';
import { type DrawTier } from '../../domain/draw/tiers';
import { GAMES, type InstantWinConfigProps } from '../../domain/instant-win/config';
import { PLAY_STATUSES, type InstantWinPlayProps } from '../../domain/instant-win/play';
import { type LoyaltyAccountProps } from '../../domain/loyalty/account';
import { LEDGER_KINDS, type PointsLedgerEntry } from '../../domain/loyalty/ledger';
import { type PointsLot } from '../../domain/loyalty/lots';
import { VOID_POLICIES, type LoyaltyProgramProps } from '../../domain/loyalty/program';
import { COST_SOURCES, FULFILMENT_METHODS, type PrizeProps } from '../../domain/prize';
import { FRAUD_FLAGS } from '../../domain/referral/fraud';
import {
  REFERRAL_STATUSES,
  type ReferralCodeProps,
  type ReferralProps,
} from '../../domain/referral/referral';
import { WINNER_STATUSES, type PrizeClaimDetails, type WinnerProps } from '../../domain/winner';

/** Postgres timestamps arrive as ISO strings (PostgREST and to_jsonb). */
const ts = z.string().transform((s) => new Date(s));
const tsNull = ts.nullable();
const int = z.number().int();
/** bigint columns arrive as JSON numbers (PostgREST) or strings (jsonb money); both become bigint. */
const minor = z.union([z.number(), z.string()]).transform((v) => BigInt(v));
const big = z.union([z.number(), z.string()]).transform((v) => Number(v));
const str = z.string();
const strNull = z.string().nullable();
const MoneyJson = z.object({ amount: z.string(), currency: z.string() });

// -------------------------------------------------------------------------------------------------
// Prizes
// -------------------------------------------------------------------------------------------------
export const PrizeRowSchema = z.object({
  id: str,
  organization_id: str,
  name: str,
  description: strNull,
  image_file_ids: z.array(str),
  value_minor: minor,
  currency: str,
  cost_source: z.enum(COST_SOURCES),
  product_id: strNull,
  fulfilment_methods: z.array(z.enum(FULFILMENT_METHODS)),
  claim_window_days: int,
  stock: int,
  is_active: z.boolean(),
  version: int,
  created_at: ts,
  updated_at: ts,
  deleted_at: tsNull,
});

export function toPrizeProps(row: z.output<typeof PrizeRowSchema>): PrizeProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    name: row.name,
    description: row.description,
    imageFileIds: row.image_file_ids.map((id) => asId<'FileId'>(id)),
    value: Money.of(row.value_minor, row.currency.trim()),
    costSource: row.cost_source,
    productId: row.product_id,
    fulfilmentMethods: row.fulfilment_methods,
    claimWindowDays: row.claim_window_days,
    stock: row.stock,
    isActive: row.is_active,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/** Catalog columns a prize write sends (stock only on insert). */
export function prizeColumns(p: PrizeProps): Record<string, unknown> {
  return {
    name: p.name,
    description: p.description,
    image_file_ids: [...p.imageFileIds],
    value_minor: p.value.amount.toString(),
    currency: p.value.currency.code,
    cost_source: p.costSource,
    product_id: p.productId,
    fulfilment_methods: [...p.fulfilmentMethods],
    claim_window_days: p.claimWindowDays,
    is_active: p.isActive,
    deleted_at: p.deletedAt?.toISOString() ?? null,
  };
}

// -------------------------------------------------------------------------------------------------
// Draws
// -------------------------------------------------------------------------------------------------
const TierJsonSchema = z.object({
  id: str,
  tierNo: int,
  name: str,
  prizeId: str,
  winnerCount: int,
  alternateCount: int,
});

export const TierRowSchema = z.object({
  id: str,
  draw_id: str,
  tier_no: int,
  name: str,
  prize_id: str,
  winner_count: int,
  alternate_count: int,
});

export const DrawRowSchema = z.object({
  id: str,
  organization_id: str,
  campaign_id: str,
  name: str,
  description: strNull,
  status: z.enum(DRAW_STATUSES),
  mode: z.enum(DRAW_MODES),
  scheduled_at: ts,
  entries_close_at: ts,
  timezone: str,
  entropy_source: z.enum(ENTROPY_SOURCES),
  entropy_announced: str,
  one_prize_per_customer: z.boolean(),
  terms: str,
  jurisdiction: str,
  eligible_regions: z.array(str),
  minimum_age: int.nullable(),
  free_entry_enabled: z.boolean(),
  seed_commitment_hash: strNull,
  committed_entry_list_hash: strNull,
  committed_entry_count: int.nullable(),
  algorithm_version: str,
  committed_at: tsNull,
  started_at: tsNull,
  completed_at: tsNull,
  cancelled_at: tsNull,
  cancel_reason: strNull,
  proof_file_id: strNull,
  version: int,
  created_at: ts,
  updated_at: ts,
  tiers: z.array(TierJsonSchema).optional(),
});

export function tierFromRow(t: z.output<typeof TierRowSchema>): z.output<typeof TierJsonSchema> {
  return {
    id: t.id,
    tierNo: t.tier_no,
    name: t.name,
    prizeId: t.prize_id,
    winnerCount: t.winner_count,
    alternateCount: t.alternate_count,
  };
}

export function toDrawProps(
  row: z.output<typeof DrawRowSchema>,
  tiers = row.tiers ?? [],
): DrawProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    campaignId: asId(row.campaign_id),
    name: row.name,
    description: row.description,
    status: row.status,
    mode: row.mode,
    scheduledAt: row.scheduled_at,
    entriesCloseAt: row.entries_close_at,
    timezone: row.timezone,
    entropy: { source: row.entropy_source, value: row.entropy_announced },
    onePrizePerCustomer: row.one_prize_per_customer,
    compliance: {
      terms: row.terms,
      jurisdiction: row.jurisdiction.trim(),
      eligibleRegions: row.eligible_regions,
      minimumAge: row.minimum_age,
      freeEntryEnabled: row.free_entry_enabled,
    },
    tiers: [...tiers]
      .sort((a, b) => a.tierNo - b.tierNo)
      .map((t): DrawTier => ({
        id: asId(t.id),
        tierNo: t.tierNo,
        name: t.name,
        prizeId: asId(t.prizeId),
        winnerCount: t.winnerCount,
        alternateCount: t.alternateCount,
      })),
    seedCommitmentHash: row.seed_commitment_hash,
    committedEntryListHash: row.committed_entry_list_hash,
    committedEntryCount: row.committed_entry_count,
    algorithmVersion: row.algorithm_version,
    committedAt: row.committed_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    proofFileId: row.proof_file_id === null ? null : asId(row.proof_file_id),
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The payload `engagement_save_draw` takes. */
export function drawToSaveJson(draw: Draw): Record<string, unknown> {
  const d = draw.snapshot();
  return {
    id: d.id,
    campaignId: d.campaignId,
    name: d.name,
    description: d.description,
    mode: d.mode,
    scheduledAt: d.scheduledAt.toISOString(),
    entriesCloseAt: d.entriesCloseAt.toISOString(),
    timezone: d.timezone,
    entropySource: d.entropy.source,
    entropyValue: d.entropy.value,
    onePrizePerCustomer: d.onePrizePerCustomer,
    compliance: { ...d.compliance, eligibleRegions: [...d.compliance.eligibleRegions] },
    tiers: d.tiers.map((t) => ({
      id: t.id,
      tierNo: t.tierNo,
      name: t.name,
      prizeId: t.prizeId,
      winnerCount: t.winnerCount,
      alternateCount: t.alternateCount,
    })),
  };
}

export const EntryRowSchema = z.object({
  id: str,
  organization_id: str,
  campaign_id: str,
  draw_id: strNull,
  customer_id: str,
  source: z.enum(ENTRY_SOURCES),
  source_ref: str,
  source_invoice_id: strNull,
  weight: int,
  status: z.enum(ENTRY_STATUSES),
  ineligible_reason: z.enum(INELIGIBLE_REASONS).nullable(),
  created_at: ts,
});

export function toEntryProps(row: z.output<typeof EntryRowSchema>): DrawEntryProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    campaignId: asId(row.campaign_id),
    drawId: row.draw_id === null ? null : asId(row.draw_id),
    customerId: asId(row.customer_id),
    source: row.source,
    sourceRef: row.source_ref,
    sourceInvoiceId: row.source_invoice_id === null ? null : asId(row.source_invoice_id),
    weight: row.weight,
    status: row.status,
    ineligibleReason: row.ineligible_reason,
    createdAt: row.created_at,
  };
}

const ParticipantSchema = z.object({
  entryId: str,
  customerId: str,
  participantKey: str,
  weight: int,
});
export const RunStateSchema = z.object({
  draw: DrawRowSchema,
  participants: z.array(ParticipantSchema),
  excluded: z.array(ParticipantSchema.extend({ reason: str })),
});

export const ResultRowSchema = z.object({
  rank: int,
  entry_id: str,
  customer_id: str,
  tier_no: int,
  is_alternate: z.boolean(),
  winner_id: str,
});

export function toResultRow(row: z.output<typeof ResultRowSchema>): DrawResultRow {
  return {
    rank: row.rank,
    entryId: asId(row.entry_id),
    customerId: asId(row.customer_id),
    tierNo: row.tier_no,
    isAlternate: row.is_alternate,
    winnerId: asId(row.winner_id),
  };
}

// -------------------------------------------------------------------------------------------------
// Winners
// -------------------------------------------------------------------------------------------------
const ClaimSchema = z.union([
  z.object({
    method: z.literal('delivery'),
    address: z.object({
      line1: str,
      line2: strNull.optional(),
      city: str,
      stateCode: strNull.optional(),
      pincode: str,
      phone: strNull.optional(),
    }),
  }),
  z.object({ method: z.literal('pickup'), pickupAt: str, branchId: strNull.optional() }),
]);

export const WinnerRowSchema = z.object({
  id: str,
  organization_id: str,
  draw_id: strNull,
  play_id: strNull,
  customer_id: str,
  prize_id: str,
  tier_no: int.nullable(),
  status: z.enum(WINNER_STATUSES),
  announced_at: ts,
  claim_deadline: ts,
  verified_at: tsNull,
  verified_by: strNull,
  claim: ClaimSchema.nullable(),
  claimed_at: tsNull,
  fulfilment: z
    .object({
      carrier: strNull.optional(),
      trackingRef: strNull.optional(),
      note: strNull.optional(),
    })
    .nullable(),
  fulfilling_at: tsNull,
  delivered_at: tsNull,
  forfeited_at: tsNull,
  forfeit_reason: strNull,
  photo_file_id: strNull,
  testimonial: strNull,
  photo_opt_in: z.boolean(),
  version: int,
});

function toClaim(claim: z.output<typeof ClaimSchema> | null): PrizeClaimDetails | null {
  if (claim === null) return null;
  if (claim.method === 'pickup')
    return { method: 'pickup', pickupAt: claim.pickupAt, branchId: claim.branchId ?? null };
  const a = claim.address;
  return {
    method: 'delivery',
    address: {
      line1: a.line1,
      line2: a.line2 ?? null,
      city: a.city,
      stateCode: a.stateCode ?? null,
      pincode: a.pincode,
      phone: a.phone ?? null,
    },
  };
}

export function toWinnerProps(row: z.output<typeof WinnerRowSchema>): WinnerProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    drawId: row.draw_id === null ? null : asId(row.draw_id),
    playId: row.play_id === null ? null : asId(row.play_id),
    customerId: asId(row.customer_id),
    prizeId: asId(row.prize_id),
    tierNo: row.tier_no,
    status: row.status,
    announcedAt: row.announced_at,
    claimDeadline: row.claim_deadline,
    verifiedAt: row.verified_at,
    verifiedBy: row.verified_by === null ? null : asId(row.verified_by),
    claim: toClaim(row.claim),
    claimedAt: row.claimed_at,
    fulfilment:
      row.fulfilment === null
        ? null
        : {
            carrier: row.fulfilment.carrier ?? null,
            trackingRef: row.fulfilment.trackingRef ?? null,
            note: row.fulfilment.note ?? null,
          },
    fulfillingAt: row.fulfilling_at,
    deliveredAt: row.delivered_at,
    forfeitedAt: row.forfeited_at,
    forfeitReason: row.forfeit_reason,
    photoFileId: row.photo_file_id === null ? null : asId(row.photo_file_id),
    testimonial: row.testimonial,
    photoOptIn: row.photo_opt_in,
    version: row.version,
  };
}

// -------------------------------------------------------------------------------------------------
// Instant win
// -------------------------------------------------------------------------------------------------
const SegmentJsonSchema = z.object({
  label: str,
  prizeId: strNull,
  voucherValue: MoneyJson.nullable(),
  oddsBp: int,
});

export const ConfigRowSchema = z.object({
  campaign_id: str,
  organization_id: str,
  game: z.enum(GAMES),
  segments: z.array(SegmentJsonSchema),
  budget_minor: minor,
  spent_minor: minor,
  currency: str,
  plays_cap: int.nullable(),
  plays_used: int,
  is_active: z.boolean(),
  config_version: int,
});

export function toConfigProps(row: z.output<typeof ConfigRowSchema>): InstantWinConfigProps {
  const currency = row.currency.trim();
  return {
    campaignId: asId(row.campaign_id),
    organizationId: asId(row.organization_id),
    game: row.game,
    segments: row.segments.map((s) => ({
      label: s.label,
      prizeId: s.prizeId === null ? null : asId(s.prizeId),
      voucherValue:
        s.voucherValue === null ? null : Money.of(s.voucherValue.amount, s.voucherValue.currency),
      oddsBp: s.oddsBp,
    })),
    budget: Money.of(row.budget_minor, currency),
    spent: Money.of(row.spent_minor, currency),
    playsCap: row.plays_cap,
    playsUsed: row.plays_used,
    isActive: row.is_active,
    version: row.config_version,
  };
}

export function configToJson(c: InstantWinConfigProps): Record<string, unknown> {
  return {
    campaignId: c.campaignId,
    game: c.game,
    segments: c.segments.map((s) => ({
      label: s.label,
      prizeId: s.prizeId,
      voucherValue: s.voucherValue?.toJSON() ?? null,
      oddsBp: s.oddsBp,
    })),
    budgetMinor: c.budget.amount.toString(),
    currency: c.budget.currency.code,
    playsCap: c.playsCap,
    isActive: c.isActive,
  };
}

export const PlayRowSchema = z.object({
  id: str,
  organization_id: str,
  campaign_id: str,
  customer_id: str,
  grant_id: str,
  game: z.enum(GAMES).nullable(),
  status: z.enum(PLAY_STATUSES),
  segments: z.array(z.object({ label: str, isWinning: z.boolean() })),
  outcome: z.enum(['win', 'lose']).nullable(),
  winning_segment: int.nullable(),
  roll: int.nullable(),
  fallback_roll: int.nullable(),
  prize_id: strNull,
  voucher_value_minor: minor.nullable(),
  currency: str,
  winner_id: strNull,
  played_at: tsNull,
  created_at: ts,
});

export function toPlayProps(row: z.output<typeof PlayRowSchema>): InstantWinPlayProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    campaignId: asId(row.campaign_id),
    customerId: asId(row.customer_id),
    grantRef: row.grant_id,
    status: row.status,
    game: row.game,
    segments: row.segments,
    outcome: row.outcome,
    segmentIndex: row.winning_segment,
    roll: row.roll,
    fallbackRoll: row.fallback_roll,
    prizeId: row.prize_id === null ? null : asId(row.prize_id),
    voucherValue:
      row.voucher_value_minor === null
        ? null
        : Money.of(row.voucher_value_minor, row.currency.trim()),
    winnerId: row.winner_id === null ? null : asId(row.winner_id),
    playedAt: row.played_at,
    createdAt: row.created_at,
  };
}

// -------------------------------------------------------------------------------------------------
// Loyalty
// -------------------------------------------------------------------------------------------------
const TierDefinitionJson = z.object({
  key: str,
  name: str,
  threshold: int,
  earnMultiplierBp: int,
  perks: z.array(str),
});
const ReferralJson = z.object({
  enabled: z.boolean(),
  minQualifyingInvoice: MoneyJson.optional(),
  maxReferralsPerReferrer: int.nullable().optional(),
  deviceReuseLimit: int.optional(),
  velocityWindowDays: int.optional(),
});

export const ProgramRowSchema = z.object({
  organization_id: str,
  earn_rate_bp: int,
  visit_points: int,
  min_spend_minor: minor,
  currency: str,
  redeem_value_minor_per_point: minor,
  min_redeem_points: int,
  tiers: z.array(TierDefinitionJson),
  expiry_months: int.nullable(),
  void_policy: z.enum(VOID_POLICIES),
  referral: ReferralJson,
  is_active: z.boolean(),
  version: int,
});

export function toProgramProps(row: z.output<typeof ProgramRowSchema>): LoyaltyProgramProps {
  const currency = row.currency.trim();
  const r = row.referral;
  return {
    organizationId: asId(row.organization_id),
    earnRateBp: row.earn_rate_bp,
    visitPoints: row.visit_points,
    minSpend: Money.of(row.min_spend_minor, currency),
    redeemValuePerPoint: Money.of(row.redeem_value_minor_per_point, currency),
    minRedeemPoints: row.min_redeem_points,
    tiers: row.tiers,
    expiryMonths: row.expiry_months,
    voidPolicy: row.void_policy,
    referral: {
      enabled: r.enabled,
      minQualifyingInvoice: r.minQualifyingInvoice
        ? Money.of(r.minQualifyingInvoice.amount, r.minQualifyingInvoice.currency)
        : Money.zero(currency),
      maxReferralsPerReferrer: r.maxReferralsPerReferrer ?? null,
      deviceReuseLimit: r.deviceReuseLimit ?? 2,
      velocityWindowDays: r.velocityWindowDays ?? 30,
    },
    isActive: row.is_active,
    version: row.version,
  };
}

export function programToJson(p: LoyaltyProgramProps): Record<string, unknown> {
  return {
    earnRateBp: p.earnRateBp,
    visitPoints: p.visitPoints,
    minSpendMinor: p.minSpend.amount.toString(),
    currency: p.minSpend.currency.code,
    redeemValueMinorPerPoint: p.redeemValuePerPoint.amount.toString(),
    minRedeemPoints: p.minRedeemPoints,
    tiers: p.tiers,
    expiryMonths: p.expiryMonths,
    voidPolicy: p.voidPolicy,
    referral: {
      enabled: p.referral.enabled,
      minQualifyingInvoice: p.referral.minQualifyingInvoice.toJSON(),
      maxReferralsPerReferrer: p.referral.maxReferralsPerReferrer,
      deviceReuseLimit: p.referral.deviceReuseLimit,
      velocityWindowDays: p.referral.velocityWindowDays,
    },
    isActive: p.isActive,
  };
}

export const LotRowSchema = z.object({
  id: str,
  points: big,
  remaining: big,
  expires_at: tsNull,
  created_at: ts,
});

export function toLot(row: z.output<typeof LotRowSchema>): PointsLot {
  return {
    id: asId(row.id),
    points: row.points,
    remaining: row.remaining,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export const AccountRowSchema = z.object({
  organization_id: str,
  customer_id: str,
  balance: big,
  lifetime_points: big,
  tier_key: strNull,
  tier_since: tsNull,
  tier_floor_key: strNull,
  merged_into_customer_id: strNull,
  version: int,
  updated_at: ts,
  lots: z.array(LotRowSchema).optional(),
});

export function toAccountProps(
  row: z.output<typeof AccountRowSchema>,
  lots = row.lots ?? [],
): LoyaltyAccountProps {
  return {
    organizationId: asId(row.organization_id),
    customerId: asId(row.customer_id),
    balance: row.balance,
    lifetimePoints: row.lifetime_points,
    tierKey: row.tier_key,
    tierSince: row.tier_since,
    tierFloorKey: row.tier_floor_key,
    lots: lots.map(toLot),
    mergedIntoCustomerId:
      row.merged_into_customer_id === null ? null : asId(row.merged_into_customer_id),
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export const LedgerRowSchema = z.object({
  id: str,
  seq: big,
  organization_id: str,
  customer_id: str,
  delta: big,
  balance_after: big,
  kind: z.enum(LEDGER_KINDS),
  source_type: str,
  source_id: strNull,
  source_invoice_id: strNull,
  campaign_id: strNull,
  lot_id: strNull,
  expires_at: tsNull,
  details: z.record(z.string(), z.unknown()),
  at: ts,
});

export function toLedgerEntry(row: z.output<typeof LedgerRowSchema>): PointsLedgerEntry {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    customerId: asId(row.customer_id),
    delta: row.delta,
    balanceAfter: row.balance_after,
    kind: row.kind,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceInvoiceId: row.source_invoice_id === null ? null : asId(row.source_invoice_id),
    campaignId: row.campaign_id === null ? null : asId(row.campaign_id),
    lotId: row.lot_id === null ? null : asId(row.lot_id),
    expiresAt: row.expires_at,
    details: row.details,
    at: row.at,
  };
}

/** The `{ entries, replayed, account }` shape every points function returns. */
export const LedgerWriteSchema = z.object({
  entries: z.array(LedgerRowSchema),
  replayed: z.boolean(),
  account: AccountRowSchema.nullable().optional(),
});

// -------------------------------------------------------------------------------------------------
// Referrals
// -------------------------------------------------------------------------------------------------
export const CodeRowSchema = z.object({
  id: str,
  organization_id: str,
  customer_id: str,
  code: str,
  link_slug: str,
  device_id: strNull,
  created_at: ts,
});

export function toCodeProps(row: z.output<typeof CodeRowSchema>): ReferralCodeProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    customerId: asId(row.customer_id),
    code: row.code,
    linkSlug: row.link_slug,
    deviceId: row.device_id,
    createdAt: row.created_at,
  };
}

export const ReferralRowSchema = z.object({
  id: str,
  organization_id: str,
  code_id: str,
  referrer_customer_id: str,
  referred_customer_id: str,
  status: z.enum(REFERRAL_STATUSES),
  referred_device_id: strNull,
  qualifying_invoice_id: strNull,
  fraud_flags: z.array(z.enum(FRAUD_FLAGS)),
  reject_reason: strNull,
  qualified_at: tsNull,
  rewarded_at: tsNull,
  created_at: ts,
  updated_at: ts,
});

export function toReferralProps(row: z.output<typeof ReferralRowSchema>): ReferralProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    codeId: asId(row.code_id),
    referrerCustomerId: asId(row.referrer_customer_id),
    referredCustomerId: asId(row.referred_customer_id),
    status: row.status,
    referredDeviceId: row.referred_device_id,
    qualifyingInvoiceId:
      row.qualifying_invoice_id === null ? null : asId(row.qualifying_invoice_id),
    fraudFlags: row.fraud_flags,
    rejectReason: row.reject_reason,
    createdAt: row.created_at,
    qualifiedAt: row.qualified_at,
    rewardedAt: row.rewarded_at,
    updatedAt: row.updated_at,
  };
}

export function referralToJson(r: ReferralProps): Record<string, unknown> {
  return {
    id: r.id,
    organizationId: r.organizationId,
    codeId: r.codeId,
    referrerCustomerId: r.referrerCustomerId,
    referredCustomerId: r.referredCustomerId,
    status: r.status,
    referredDeviceId: r.referredDeviceId,
    fraudFlags: [...r.fraudFlags],
    rejectReason: r.rejectReason,
  };
}
