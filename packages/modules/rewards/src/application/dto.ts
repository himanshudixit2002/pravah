import { type Money } from '@pravah/kernel';
import { type CampaignAnalytics } from '../domain/campaign/analytics';
import { type TraceRecord } from '../domain/campaign/award';
import { type Campaign } from '../domain/campaign/campaign';
import { type CampaignPreview } from '../domain/campaign/preview';
import { type CampaignTemplate } from '../domain/campaign/templates';
import { type ClaimProps } from '../domain/claim';
import { type CodeJobProps } from '../domain/code-job';
import { type CouponProps } from '../domain/coupon';
import { isJsonObject, jsonArray, type JsonValue } from '../domain/json';
import { type GrantRecord } from '../domain/ports';
import { type ReservationProps } from '../domain/reservation';
import { describe as describeText } from '../domain/rules/types';
import { type VoucherProps } from '../domain/voucher';
import { walletState, type WalletEntry } from '../domain/wallet';
import { type CampaignAnalyticsDto, type CampaignDto, type CampaignPreviewDto, type TemplateDto } from '../contracts/campaigns';
import { type ClaimDto, type ReviewClaimDto } from '../contracts/claims';
import { type CodeJobDto, type CouponDto, type ReservationDto, type VoucherDto } from '../contracts/codes';
import { type DescriptionDto, type MoneyDto } from '../contracts/common';
import { type EvaluationTraceDto, type RewardGrantDto, type WalletItemDto } from '../contracts/wallet';

export function moneyDto(money: Money): MoneyDto {
  return { amount: money.amount.toString(), currency: money.currency.code };
}

export function moneyOrNull(money: Money | null): MoneyDto | null {
  return money === null ? null : moneyDto(money);
}

const iso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export function toCampaignDto(campaign: Campaign): CampaignDto {
  const p = campaign.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    name: p.name,
    description: p.description,
    terms: p.terms,
    jurisdiction: p.jurisdiction,
    templateKey: p.templateKey,
    status: p.status,
    schedule: {
      startsAt: p.schedule.startsAt.toISOString(),
      endsAt: iso(p.schedule.endsAt),
      timezone: p.schedule.timezone,
      activeDays: [...p.schedule.activeDays],
      activeHours: p.schedule.activeHours,
    },
    budget: moneyOrNull(p.budget),
    spent: moneyDto(p.spent),
    issuanceCap: p.issuanceCap,
    issuedCount: p.issuedCount,
    perCustomerLimit: p.perCustomerLimit,
    perDayLimit: p.perDayLimit,
    eligibility: {
      branchIds: [...p.eligibility.branchIds],
      productIds: [...p.eligibility.productIds],
      categoryIds: [...p.eligibility.categoryIds],
      segmentIds: [...p.eligibility.segmentIds],
    },
    stacking: p.stacking,
    priority: p.priority,
    rules: p.rules,
    rulesVersion: p.rulesVersion,
    accountingTreatment: p.accountingTreatment,
    onRefund: p.onRefund,
    noPurchaseRoute: p.noPurchaseRoute,
    currency: p.currency,
    version: p.version,
    activatedAt: iso(p.activatedAt),
    endedAt: iso(p.endedAt),
    endedReason: p.endedReason,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toPreviewDto(preview: CampaignPreview): CampaignPreviewDto {
  return {
    ...preview,
    activeDays: [...preview.activeDays],
    rules: preview.rules.map((r) => ({
      ruleId: r.ruleId,
      name: r.name,
      condition: toDescriptionDto(r.condition),
      rewards: r.rewards.map(toDescriptionDto),
    })),
  };
}

export function toDescriptionDto(d: { key: string; params: Readonly<Record<string, unknown>>; text: string }): DescriptionDto {
  return { key: d.key, params: { ...d.params }, text: d.text };
}

export function toAnalyticsDto(a: CampaignAnalytics): CampaignAnalyticsDto {
  return {
    ...a,
    rewardCost: moneyDto(a.rewardCost),
    attributedRevenue: moneyDto(a.attributedRevenue),
    byBranch: a.byBranch.map((b) => ({ branchId: b.branchId, redeemed: b.redeemed, rewardCost: moneyDto(b.rewardCost) })),
    funnel: a.funnel.map((f) => ({ stage: f.stage, count: f.count })),
  };
}

export function toTemplateDto(t: CampaignTemplate): TemplateDto {
  return { key: t.key, name: t.name, description: t.description, rules: t.rules, defaults: t.defaults };
}

export function toVoucherDto(v: VoucherProps): VoucherDto {
  return {
    id: v.id,
    organizationId: v.organizationId,
    campaignId: v.campaignId,
    code: v.code,
    codeType: v.codeType,
    status: v.status,
    customerId: v.customerId,
    value: moneyOrNull(v.value),
    giftId: v.giftId,
    tierKey: v.tierKey,
    issuedAt: iso(v.issuedAt),
    claimedAt: iso(v.claimedAt),
    redeemedAt: iso(v.redeemedAt),
    expiresAt: iso(v.expiresAt),
    revokedAt: iso(v.revokedAt),
    revokeReason: v.revokeReason,
    sourceInvoiceId: v.sourceInvoiceId,
    redeemedInvoiceId: v.redeemedInvoiceId,
    redeemedBranchId: v.redeemedBranchId,
    version: v.version,
    createdAt: v.createdAt.toISOString(),
  };
}

export function toCouponDto(c: CouponProps): CouponDto {
  return {
    id: c.id,
    organizationId: c.organizationId,
    campaignId: c.campaignId,
    code: c.code,
    type: c.type,
    maxUses: c.maxUses,
    usedCount: c.usedCount,
    customerId: c.customerId,
    hasOwnDiscount: c.discount !== null,
    status: c.status,
    expiresAt: iso(c.expiresAt),
    version: c.version,
    createdAt: c.createdAt.toISOString(),
  };
}

export function toReservationDto(r: ReservationProps): ReservationDto {
  return {
    reservationId: r.id,
    kind: r.kind,
    code: r.code,
    campaignId: r.campaignId,
    invoiceId: r.invoiceId,
    amount: moneyOrNull(r.discount),
    treatment: r.treatment,
    status: r.status,
    expiresAt: r.expiresAt.toISOString(),
  };
}

export function toCodeJobDto(j: CodeJobProps): CodeJobDto {
  return {
    id: j.id,
    campaignId: j.campaignId,
    kind: j.kind,
    count: j.count,
    generated: j.generated,
    status: j.status,
    prefix: j.prefix,
    length: j.length,
    fileId: j.fileId,
    error: j.error,
    createdAt: j.createdAt.toISOString(),
    completedAt: iso(j.completedAt),
  };
}

export function toClaimDto(c: ClaimProps): ClaimDto {
  return {
    id: c.id,
    organizationId: c.organizationId,
    customerId: c.customerId,
    campaignId: c.campaignId,
    method: c.method,
    invoiceId: c.invoiceId,
    invoiceNumber: c.invoiceNumber,
    invoiceAmount: moneyOrNull(c.invoiceAmount),
    invoiceDate: c.invoiceDate,
    fileIds: [...c.fileIds],
    status: c.status,
    decisionReason: c.decisionReason,
    submittedAt: c.submittedAt.toISOString(),
    decidedAt: iso(c.decidedAt),
    version: c.version,
  };
}

export function toReviewClaimDto(c: ClaimProps): ReviewClaimDto {
  return {
    ...toClaimDto(c),
    riskScore: c.riskScore,
    riskFactors: c.riskFactors.map((f) => ({ key: f.key, points: f.points, detail: toDescriptionDto(f.detail) })),
    reviewerId: c.reviewerId,
  };
}

export function toWalletItemDto(entry: WalletEntry, now: Date, qrPayload: string | null): WalletItemDto {
  return {
    kind: entry.kind,
    id: entry.id,
    organizationId: entry.organizationId,
    organizationName: entry.organizationName,
    organizationSlug: entry.organizationSlug,
    campaignId: entry.campaignId,
    campaignName: entry.campaignName,
    code: entry.code,
    state: walletState(entry, now),
    value: moneyOrNull(entry.value),
    giftId: entry.giftId,
    tierKey: entry.tierKey,
    issuedAt: iso(entry.issuedAt),
    redeemedAt: iso(entry.redeemedAt),
    expiresAt: iso(entry.expiresAt),
    usesLeft: entry.usesLeft,
    qrPayload,
  };
}

export function toGrantDto(g: GrantRecord): RewardGrantDto {
  return {
    id: g.id,
    campaignId: g.campaignId,
    customerId: g.customerId,
    ruleId: g.ruleId,
    rewardType: g.rewardType,
    sourceType: g.sourceType,
    sourceId: g.sourceId,
    voucherId: g.voucherId,
    payload: { ...g.payload },
    grantedAt: g.createdAt.toISOString(),
  };
}

function matchedRuleSummaries(trace: JsonValue | undefined): DescriptionDto[] {
  if (!isJsonObject(trace)) return [];
  const evaluation = trace.evaluation;
  if (!isJsonObject(evaluation)) return [];
  const out: DescriptionDto[] = [];
  for (const rule of jsonArray(evaluation.rules)) {
    if (!isJsonObject(rule) || rule.matched !== true) continue;
    const name = typeof rule.name === 'string' ? rule.name : '';
    out.push(toDescriptionDto(describeText('trace.rule_matched', `Matched "${name}"`, { rule: name })));
  }
  return out;
}

export function toTraceDto(t: TraceRecord): EvaluationTraceDto {
  return {
    traceId: t.id,
    campaignId: t.campaignId,
    sourceType: t.sourceType,
    sourceId: t.sourceId,
    facts: { ...t.facts },
    trace: { ...t.trace },
    summary: matchedRuleSummaries(t.trace),
    evaluatedAt: t.createdAt.toISOString(),
  };
}
