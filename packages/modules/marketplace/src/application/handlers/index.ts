import { type AnyEventHandler } from '@pravah/events';
import { type MarketplaceDeps } from '../deps';
import { customerMergedHandler } from './customers';
import {
  branchCreatedHandler,
  organizationCreatedHandler,
  organizationReactivatedHandler,
  organizationSuspendedHandler,
  organizationVerifiedHandler,
  subscriptionChangedHandler,
  verificationDecidedHandler,
} from './directory';
import {
  campaignActivatedHandler,
  campaignEndedHandler,
  campaignPausedHandler,
  rewardGrantedHandler,
} from './offers';
import {
  productPublishedHandler,
  productUnpublishedHandler,
  productUpdatedHandler,
} from './products';
import { ratingAggregateChangedHandler } from './reviews';
import { winnerAnnouncedHandler } from './winners';

/** Every subscriber of this context, ready for the event dispatcher (names are `marketplace.*`). */
export function createMarketplaceHandlers(deps: MarketplaceDeps): AnyEventHandler[] {
  return [
    productPublishedHandler(deps),
    productUnpublishedHandler(deps),
    productUpdatedHandler(deps),
    organizationCreatedHandler(deps),
    organizationVerifiedHandler(deps),
    verificationDecidedHandler(deps),
    organizationSuspendedHandler(deps),
    organizationReactivatedHandler(deps),
    branchCreatedHandler(deps),
    subscriptionChangedHandler(deps),
    campaignActivatedHandler(deps),
    campaignPausedHandler(deps),
    campaignEndedHandler(deps),
    rewardGrantedHandler(deps),
    winnerAnnouncedHandler(deps),
    ratingAggregateChangedHandler(deps),
    customerMergedHandler(deps),
  ] as AnyEventHandler[];
}
