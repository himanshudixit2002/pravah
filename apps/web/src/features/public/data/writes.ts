import 'server-only';
import { defineError, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { PUBLIC_NOT_CONNECTED, type DataSource } from '../model/loaded';
import { getRequestMarketplace } from './marketplace';

/**
 * What visitors do on public pages, one method per module use case behind it. The Server Actions
 * (`../server/actions.ts`) validate input and require a signed-in user, then call these with the
 * visitor's `ActorContext`; `getPublicWrites()` is the one place that changes when a module is
 * wired into the request container.
 */
export const PublicErrors = {
  /** The module behind this action is not wired into this build yet. */
  NotConnected: defineError(PUBLIC_NOT_CONNECTED, 'This part of the marketplace is not connected yet'),
} as const;

export interface FollowState {
  readonly following: boolean;
}

export const CLAIM_STATUSES = ['submitted', 'under_review', 'auto_matched', 'approved', 'rejected'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export interface ClaimReceipt {
  readonly claimId: string;
  readonly status: ClaimStatus;
}

export interface InvoiceClaimCommand {
  readonly businessSlug: string;
  readonly invoiceNumber: string;
  readonly amountMinor: string;
  readonly invoiceDate: string;
}

export interface UploadClaimCommand extends InvoiceClaimCommand {
  readonly fileIds: readonly string[];
  readonly captchaToken: string;
}

export interface ReviewCommand {
  readonly organizationId: string;
  readonly productId: string | null;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string | null;
}

export interface OrderLineCommand {
  readonly productId: string;
  readonly variantId: string | null;
  readonly quantity: number;
}

export interface OrderCommand {
  readonly businessSlug: string;
  readonly lines: readonly OrderLineCommand[];
  readonly fulfilment: 'pickup' | 'delivery';
  readonly note: string | null;
  readonly payOnline: boolean;
}

export interface OrderReceipt {
  readonly orderId: string;
  readonly orderNumber: string | null;
}

export interface PublicWrites {
  follow(ctx: ActorContext, organizationId: string): AsyncResult<FollowState>;
  unfollow(ctx: ActorContext, organizationId: string): AsyncResult<FollowState>;
  recordRecentSearch(ctx: ActorContext, query: string): AsyncResult<void>;
  submitQrClaim(ctx: ActorContext, payload: string): AsyncResult<ClaimReceipt>;
  submitInvoiceClaim(ctx: ActorContext, command: InvoiceClaimCommand): AsyncResult<ClaimReceipt>;
  submitUploadClaim(ctx: ActorContext, command: UploadClaimCommand): AsyncResult<ClaimReceipt>;
  postReview(ctx: ActorContext, command: ReviewCommand): AsyncResult<{ readonly reviewId: string }>;
  placeOrder(ctx: ActorContext, command: OrderCommand): AsyncResult<OrderReceipt>;
}

const pending = (source: DataSource) => () => Promise.resolve(err(PublicErrors.NotConnected({ source })));

/**
 * Follows and recent searches go to the marketplace on the visitor's own session. Pending modules
 * (README "Wiring status"): rewards (claims), reviews (posting) and orders-fulfillment (checkout)
 * answer `PUBLIC_NOT_CONNECTED`, which the forms show as "opens soon" without losing what the
 * visitor typed.
 */
const writes: PublicWrites = {
  async follow(ctx, organizationId) {
    const { module } = await getRequestMarketplace();
    const result = await module.useCases.followBusiness.execute({ organizationId }, ctx);
    return result.ok ? ok({ following: result.value.following }) : result;
  },
  async unfollow(ctx, organizationId) {
    const { module } = await getRequestMarketplace();
    const result = await module.useCases.unfollowBusiness.execute({ organizationId }, ctx);
    return result.ok ? ok({ following: result.value.following }) : result;
  },
  async recordRecentSearch(ctx, query) {
    const { module } = await getRequestMarketplace();
    return module.useCases.recordRecentSearch.execute({ query }, ctx);
  },
  submitQrClaim: pending('rewards'),
  submitInvoiceClaim: pending('rewards'),
  submitUploadClaim: pending('rewards'),
  postReview: pending('reviews'),
  placeOrder: pending('orders'),
};

export function getPublicWrites(): PublicWrites {
  return writes;
}
