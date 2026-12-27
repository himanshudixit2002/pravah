import type { Route } from 'next';
import { dashboardBase } from '@/navigation/dashboard';

/** Every growth destination, typed for `next/link` (the segments match `navigation/dashboard.ts`). */
export const growthRoutes = {
  campaigns: (orgSlug: string) => `${dashboardBase(orgSlug)}/campaigns` as Route,
  newCampaign: (orgSlug: string, template?: string) =>
    `${dashboardBase(orgSlug)}/campaigns/new${
      template ? `?${new URLSearchParams({ template }).toString()}` : ''
    }` as Route,
  campaign: (orgSlug: string, campaignId: string) =>
    `${dashboardBase(orgSlug)}/campaigns/${encodeURIComponent(campaignId)}` as Route,
  editCampaign: (orgSlug: string, campaignId: string) =>
    `${dashboardBase(orgSlug)}/campaigns/${encodeURIComponent(campaignId)}/edit` as Route,
  simulateCampaign: (orgSlug: string, campaignId: string) =>
    `${dashboardBase(orgSlug)}/campaigns/${encodeURIComponent(campaignId)}/simulate` as Route,
  vouchers: (orgSlug: string) => `${dashboardBase(orgSlug)}/vouchers` as Route,
  claims: (orgSlug: string) => `${dashboardBase(orgSlug)}/claims` as Route,
  draws: (orgSlug: string) => `${dashboardBase(orgSlug)}/draws` as Route,
  newDraw: (orgSlug: string) => `${dashboardBase(orgSlug)}/draws/new` as Route,
  draw: (orgSlug: string, drawId: string) =>
    `${dashboardBase(orgSlug)}/draws/${encodeURIComponent(drawId)}` as Route,
  liveDraw: (orgSlug: string, drawId: string) =>
    `${dashboardBase(orgSlug)}/draws/${encodeURIComponent(drawId)}/live` as Route,
  gifts: (orgSlug: string) => `${dashboardBase(orgSlug)}/gifts` as Route,
  loyalty: (orgSlug: string) => `${dashboardBase(orgSlug)}/loyalty` as Route,
  referrals: (orgSlug: string) => `${dashboardBase(orgSlug)}/referrals` as Route,
  reviews: (orgSlug: string) => `${dashboardBase(orgSlug)}/reviews` as Route,
  billing: (orgSlug: string) => `${dashboardBase(orgSlug)}/billing` as Route,
  customer: (orgSlug: string, customerId: string) =>
    `${dashboardBase(orgSlug)}/customers/${encodeURIComponent(customerId)}` as Route,
  /** The public verification page of a completed draw (`verificationPath` from engagement). */
  publicPath: (path: string) => path as Route,
};
