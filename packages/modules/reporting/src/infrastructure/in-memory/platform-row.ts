import { type LocalDate } from '../../domain/local-date';
import { type PlatformDelta } from '../../domain/platform';
import { type PlatformDay } from '../../domain/read-models';

/** One `rm_platform_daily` row. */
export type PlatformRow = PlatformDay;

export function emptyPlatformRow(day: LocalDate): PlatformRow {
  return {
    day,
    signups: 0,
    newOrgs: 0,
    activeOrgs: 0,
    invoices: 0,
    gmv: 0n,
    campaignsActive: 0,
    campaignsActivated: 0,
    vouchersIssued: 0,
    vouchersRedeemed: 0,
    onlinePayments: 0n,
    billingRevenue: 0n,
    mrr: 0n,
  };
}

export function addPlatformDelta(row: PlatformRow, delta: PlatformDelta): PlatformRow {
  return {
    ...row,
    signups: row.signups + delta.signups,
    newOrgs: row.newOrgs + delta.newOrgs,
    campaignsActivated: row.campaignsActivated + delta.campaignsActivated,
    vouchersIssued: row.vouchersIssued + delta.vouchersIssued,
    vouchersRedeemed: row.vouchersRedeemed + delta.vouchersRedeemed,
    onlinePayments: row.onlinePayments + delta.onlinePayments,
    billingRevenue: row.billingRevenue + delta.billingRevenue,
  };
}
