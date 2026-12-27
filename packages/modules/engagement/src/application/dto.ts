import { type Money, type Page } from '@pravah/kernel';
import { type PageDto } from '../contracts/common';
import {
  type DrawDto,
  type DrawProofDto,
  type DrawPublicDto,
  type MyEntryDto,
} from '../contracts/draws';
import {
  type InstantWinConfigDto,
  type MyPlayDto,
  type PlayRevealDto,
} from '../contracts/instant-win';
import { type LedgerEntryDto, type LoyaltyProgramDto } from '../contracts/loyalty';
import { type PrizeDto } from '../contracts/prizes';
import { type ReferralDto, type ReferralLinkDto } from '../contracts/referrals';
import { type MyWinningDto, type WallEntryDto, type WinnerDto } from '../contracts/winners';
import { type Draw, verificationPathOf } from '../domain/draw/draw';
import { type DrawProof } from '../domain/draw/proof';
import { countdownOf, revealSequence } from '../domain/draw/reveal';
import { budgetRemaining, type InstantWinConfigProps } from '../domain/instant-win/config';
import { type PlayReveal } from '../domain/instant-win/play';
import { type PointsLedgerEntry } from '../domain/loyalty/ledger';
import { type LoyaltyProgramProps } from '../domain/loyalty/program';
import { type Prize } from '../domain/prize';
import {
  type DrawPublicView,
  type MyEntryView,
  type MyPlayView,
  type MyWinningView,
  type WallEntry,
} from '../domain/read-models';
import { type Referral, type ReferralCodeProps } from '../domain/referral/referral';
import { type Winner } from '../domain/winner';

const iso = (at: Date): string => at.toISOString();
const isoOrNull = (at: Date | null): string | null => (at === null ? null : at.toISOString());
const money = (m: Money) => m.toJSON();

export function pageDto<T, D>(page: Page<T>, map: (item: T) => D): PageDto<D> {
  return { items: page.items.map(map), nextCursor: page.nextCursor };
}

export function toPrizeDto(prize: Prize): PrizeDto {
  const p = prize.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    name: p.name,
    description: p.description,
    imageFileIds: [...p.imageFileIds],
    value: money(p.value),
    costSource: p.costSource,
    productId: p.productId,
    fulfilmentMethods: [...p.fulfilmentMethods],
    claimWindowDays: p.claimWindowDays,
    stock: p.stock,
    isActive: p.isActive,
    version: p.version,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

export function toDrawDto(draw: Draw): DrawDto {
  const d = draw.snapshot();
  return {
    id: d.id,
    organizationId: d.organizationId,
    campaignId: d.campaignId,
    name: d.name,
    description: d.description,
    status: d.status,
    mode: d.mode,
    scheduledAt: iso(d.scheduledAt),
    entriesCloseAt: iso(d.entriesCloseAt),
    timezone: d.timezone,
    entropy: { ...d.entropy },
    onePrizePerCustomer: d.onePrizePerCustomer,
    compliance: { ...d.compliance, eligibleRegions: [...d.compliance.eligibleRegions] },
    tiers: d.tiers.map((t) => ({ ...t })),
    seedCommitmentHash: d.seedCommitmentHash,
    committedEntryListHash: d.committedEntryListHash,
    committedEntryCount: d.committedEntryCount,
    algorithmVersion: d.algorithmVersion,
    committedAt: isoOrNull(d.committedAt),
    completedAt: isoOrNull(d.completedAt),
    cancelledAt: isoOrNull(d.cancelledAt),
    cancelReason: d.cancelReason,
    version: d.version,
  };
}

export function toDrawPublicDto(view: DrawPublicView, now: Date): DrawPublicDto {
  const countdown = countdownOf(view.status, view.scheduledAt, view.entriesCloseAt, now);
  const tierName = new Map(view.tiers.map((t) => [t.tierNo, t]));
  return {
    id: view.id,
    organizationId: view.organizationId,
    organizationName: view.organizationName,
    campaignId: view.campaignId,
    name: view.name,
    description: view.description,
    status: view.status,
    phase: countdown.phase,
    scheduledAt: iso(view.scheduledAt),
    entriesCloseAt: iso(view.entriesCloseAt),
    secondsToDraw: countdown.secondsToDraw,
    secondsToEntriesClose: countdown.secondsToEntriesClose,
    entropy: { ...view.entropy },
    seedCommitmentHash: view.seedCommitmentHash,
    committedEntryListHash: view.committedEntryListHash,
    algorithmVersion: view.algorithmVersion,
    terms: view.compliance.terms,
    jurisdiction: view.compliance.jurisdiction,
    freeEntryEnabled: view.compliance.freeEntryEnabled,
    tiers: view.tiers.map((t) => ({
      tierNo: t.tierNo,
      name: t.name,
      winnerCount: t.winnerCount,
      prizeName: t.prizeName,
      prizeImageFileIds: [...t.prizeImageFileIds],
    })),
    entryCount: view.entryCount,
    completedAt: isoOrNull(view.completedAt),
    reveal:
      view.status === 'completed'
        ? revealSequence(
            view.winners.map((w) => ({
              rank: w.rank,
              tierNo: w.tierNo,
              tierName: tierName.get(w.tierNo)?.name ?? '',
              prizeName: tierName.get(w.tierNo)?.prizeName ?? '',
              maskedName: w.maskedName,
            })),
          )
        : [],
    verificationPath: view.status === 'completed' ? verificationPathOf(view.id) : null,
  };
}

export function toProofDto(proof: DrawProof): DrawProofDto {
  return {
    ...proof,
    tiers: proof.tiers.map((t) => ({ ...t })),
    entries: proof.entries.map((e) => ({ ...e })),
    excluded: proof.excluded.map((e) => ({ ...e })),
    results: proof.results.map((r) => ({ ...r })),
  };
}

export function toMyEntryDto(view: MyEntryView): MyEntryDto {
  return {
    ...view,
    scheduledAt: isoOrNull(view.scheduledAt),
    createdAt: iso(view.createdAt),
  };
}

export function toWinnerDto(winner: Winner): WinnerDto {
  const w = winner.snapshot();
  return {
    id: w.id,
    organizationId: w.organizationId,
    drawId: w.drawId,
    playId: w.playId,
    customerId: w.customerId,
    prizeId: w.prizeId,
    tierNo: w.tierNo,
    status: w.status,
    announcedAt: iso(w.announcedAt),
    claimDeadline: iso(w.claimDeadline),
    verifiedAt: isoOrNull(w.verifiedAt),
    claimMethod: w.claim?.method ?? null,
    claimedAt: isoOrNull(w.claimedAt),
    deliveredAt: isoOrNull(w.deliveredAt),
    forfeitedAt: isoOrNull(w.forfeitedAt),
    forfeitReason: w.forfeitReason,
    photoOptIn: w.photoOptIn,
    version: w.version,
  };
}

export function toWallEntryDto(entry: WallEntry): WallEntryDto {
  return { ...entry, announcedAt: iso(entry.announcedAt) };
}

export function toMyWinningDto(view: MyWinningView): MyWinningDto {
  return {
    ...view,
    fulfilmentMethods: [...view.fulfilmentMethods],
    claimDeadline: iso(view.claimDeadline),
    announcedAt: iso(view.announcedAt),
  };
}

export function toInstantWinConfigDto(config: InstantWinConfigProps): InstantWinConfigDto {
  return {
    campaignId: config.campaignId,
    organizationId: config.organizationId,
    game: config.game,
    segments: config.segments.map((s) => ({
      label: s.label,
      prizeId: s.prizeId,
      voucherValue: s.voucherValue ? money(s.voucherValue) : null,
      oddsBp: s.oddsBp,
    })),
    budget: money(config.budget),
    spent: money(config.spent),
    remaining: money(budgetRemaining(config)),
    playsCap: config.playsCap,
    playsUsed: config.playsUsed,
    isActive: config.isActive,
    version: config.version,
  };
}

export function toPlayRevealDto(reveal: PlayReveal, prizeName: string | null): PlayRevealDto {
  return {
    playId: reveal.playId,
    game: reveal.game,
    segments: reveal.segments.map((s) => ({ ...s })),
    winningSegmentIndex: reveal.winningSegmentIndex,
    outcome: reveal.outcome,
    prizeId: reveal.prizeId,
    prizeName,
    voucherValue: reveal.voucherValue ? money(reveal.voucherValue) : null,
    winnerId: reveal.winnerId,
  };
}

export function toMyPlayDto(view: MyPlayView): MyPlayDto {
  return {
    ...view,
    voucherValue: view.voucherValue ? money(view.voucherValue) : null,
    playedAt: isoOrNull(view.playedAt),
    createdAt: iso(view.createdAt),
  };
}

export function toLoyaltyProgramDto(program: LoyaltyProgramProps): LoyaltyProgramDto {
  return {
    organizationId: program.organizationId,
    earnRateBp: program.earnRateBp,
    visitPoints: program.visitPoints,
    minSpend: money(program.minSpend),
    redeemValuePerPoint: money(program.redeemValuePerPoint),
    minRedeemPoints: program.minRedeemPoints,
    tiers: program.tiers.map((t) => ({ ...t, perks: [...t.perks] })),
    expiryMonths: program.expiryMonths,
    voidPolicy: program.voidPolicy,
    referral: {
      enabled: program.referral.enabled,
      minQualifyingInvoice: money(program.referral.minQualifyingInvoice),
      maxReferralsPerReferrer: program.referral.maxReferralsPerReferrer,
      deviceReuseLimit: program.referral.deviceReuseLimit,
      velocityWindowDays: program.referral.velocityWindowDays,
    },
    isActive: program.isActive,
    version: program.version,
  };
}

export function toLedgerEntryDto(entry: PointsLedgerEntry): LedgerEntryDto {
  return {
    id: entry.id,
    customerId: entry.customerId,
    delta: entry.delta,
    balanceAfter: entry.balanceAfter,
    kind: entry.kind,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    sourceInvoiceId: entry.sourceInvoiceId,
    expiresAt: isoOrNull(entry.expiresAt),
    at: iso(entry.at),
  };
}

export function toReferralDto(referral: Referral): ReferralDto {
  const r = referral.snapshot();
  return {
    id: r.id,
    organizationId: r.organizationId,
    referrerCustomerId: r.referrerCustomerId,
    referredCustomerId: r.referredCustomerId,
    status: r.status,
    qualifyingInvoiceId: r.qualifyingInvoiceId,
    fraudFlags: [...r.fraudFlags],
    rejectReason: r.rejectReason,
    createdAt: iso(r.createdAt),
    qualifiedAt: isoOrNull(r.qualifiedAt),
    rewardedAt: isoOrNull(r.rewardedAt),
  };
}

export function toReferralLinkDto(code: ReferralCodeProps, link: string): ReferralLinkDto {
  return {
    codeId: code.id,
    organizationId: code.organizationId,
    customerId: code.customerId,
    code: code.code,
    link,
    createdAt: iso(code.createdAt),
  };
}
