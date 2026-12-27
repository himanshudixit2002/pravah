import { notConnected, type DataSource } from '../model/loaded';
import { type DrawReads, type OfferReads, type ReviewReads } from './ports';

/**
 * Adapters for modules that are not wired into the web app yet (README "Wiring status"): every read
 * answers `not-connected`, which pages show as an honest "arriving soon" state. They hold no data,
 * fake or otherwise; wiring replaces them in `./reads.ts` with the module's adapter.
 */
const pending = (source: DataSource) => () => Promise.resolve(notConnected(source));

export const notConnectedReviews: ReviewReads = {
  forBusiness: pending('reviews'),
  forProduct: pending('reviews'),
};

export const notConnectedDraws: DrawReads = {
  draw: pending('engagement'),
  verification: pending('engagement'),
};

export const notConnectedOffers: OfferReads = {
  terms: pending('rewards'),
};
