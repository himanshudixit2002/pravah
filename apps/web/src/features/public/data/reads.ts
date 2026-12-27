import 'server-only';
import { anonymousContext, getPublicMarketplace } from './marketplace';
import { createMarketplaceReads } from './marketplace-reads';
import { notConnectedDraws, notConnectedOffers, notConnectedReviews } from './not-connected';
import { type PublicReads } from './ports';

/**
 * Which adapter answers each public read: the one place that changes when a module is wired.
 *
 * | Port        | Module      | Status                                                             |
 * | ----------- | ----------- | ------------------------------------------------------------------ |
 * | marketplace | marketplace | wired (anon client, `./marketplace.ts`)                            |
 * | reviews     | reviews     | pending: its composition needs sales and platform-admin gateways  |
 * | draws       | engagement  | pending: no Supabase adapter yet                                   |
 * | offers      | rewards     | pending: package has no public entry yet                           |
 *
 * Finished modules are read directly through the shell's cached helpers in `src/server/query.ts`
 * (organizations' public profile, billing-plans' plans, files' public URLs).
 */
const reads: PublicReads = {
  marketplace: createMarketplaceReads(getPublicMarketplace, anonymousContext),
  reviews: notConnectedReviews,
  draws: notConnectedDraws,
  offers: notConnectedOffers,
};

export function getPublicReads(): PublicReads {
  return reads;
}
