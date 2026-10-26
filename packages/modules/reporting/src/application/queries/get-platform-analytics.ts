import { err, ok, requirePlatformAdmin, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetPlatformAnalyticsInputSchema,
  PLATFORM_MAX_DAYS,
  type GetPlatformAnalyticsInput,
  type PlatformAnalyticsDto,
} from '../../contracts/analytics';
import { ReportingErrors } from '../../domain/errors';
import { dayRange, rangeLength } from '../../domain/period';
import { PLATFORM_CURRENCY } from '../../domain/platform';
import { type ReportingDeps } from '../deps';
import { moneyDto } from '../dto';
import { parseInput } from '../validate';

/** Admin console: signups, new and active businesses, GMV, campaign volume and MRR per day. */
export class GetPlatformAnalyticsQuery {
  constructor(private readonly deps: Pick<ReportingDeps, 'platformAnalytics'>) {}

  async execute(
    input: GetPlatformAnalyticsInput,
    ctx: ActorContext,
  ): AsyncResult<PlatformAnalyticsDto> {
    const admin = requirePlatformAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(GetPlatformAnalyticsInputSchema, input);
    if (!parsed.ok) return parsed;
    const range = dayRange(parsed.value.from, parsed.value.to);
    if (!range.ok) return range;
    if (rangeLength(range.value) > PLATFORM_MAX_DAYS) {
      return err(ReportingErrors.RangeInvalid({ reason: `at most ${PLATFORM_MAX_DAYS} days` }));
    }
    const analytics = await this.deps.platformAnalytics.analytics(range.value);
    if (!analytics.ok) return analytics;
    const a = analytics.value;
    const sumCount = (pick: (d: (typeof a.days)[number]) => number) =>
      a.days.reduce((s, d) => s + pick(d), 0);
    const sumMoney = (pick: (d: (typeof a.days)[number]) => bigint) =>
      a.days.reduce((s, d) => s + pick(d), 0n);
    return ok({
      range: a.range,
      currency: PLATFORM_CURRENCY,
      days: a.days.map((d) => ({
        ...d,
        gmv: d.gmv.toString(),
        onlinePayments: d.onlinePayments.toString(),
        billingRevenue: d.billingRevenue.toString(),
        mrr: d.mrr.toString(),
      })),
      totals: {
        signups: sumCount((d) => d.signups),
        newOrgs: sumCount((d) => d.newOrgs),
        invoices: sumCount((d) => d.invoices),
        gmv: moneyDto(
          sumMoney((d) => d.gmv),
          PLATFORM_CURRENCY,
        ),
        vouchersIssued: sumCount((d) => d.vouchersIssued),
        vouchersRedeemed: sumCount((d) => d.vouchersRedeemed),
        onlinePayments: moneyDto(
          sumMoney((d) => d.onlinePayments),
          PLATFORM_CURRENCY,
        ),
        billingRevenue: moneyDto(
          sumMoney((d) => d.billingRevenue),
          PLATFORM_CURRENCY,
        ),
      },
      activeOrganizations: a.activeOrganizations,
      currentMrr: moneyDto(a.currentMrr, PLATFORM_CURRENCY),
      payingSubscriptions: a.payingSubscriptions,
    });
  }
}
