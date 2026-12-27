'use server';

import { CommonErrors, DEFAULT_TIMEZONE, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { getPlatform } from '@/server/platform';
import {
  getPublicWrites,
  type ClaimReceipt,
  type FollowState,
  type OrderReceipt,
} from '../data/writes';
import { QrClaimSchema, invoiceClaimSchema, isoDateIn, uploadClaimSchema } from '../model/claim-schemas';
import { CART_MAX_LINES, CART_MAX_QUANTITY } from '../model/cart';

/**
 * The public marketplace's Server Actions. Each validates its input with Zod, requires a signed-in
 * visitor (anonymous calls get `UNAUTHENTICATED`, which the forms turn into a sign-in redirect that
 * comes back) and hands over to the module use case through `getPublicWrites()`.
 */
const SlugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/);
const UuidSchema = z.uuid();

type Actor = () => Promise<{ readonly ctx: ActorContext; readonly session: unknown }>;

async function signedIn(actor: Actor): Promise<ActorContext | null> {
  const resolved = await actor();
  return resolved.session ? resolved.ctx : null;
}

/** "Today" for claim dates, in India time (the claimant's zone is not known server-side). */
function claimToday(): string {
  return isoDateIn(getPlatform().clock.now(), DEFAULT_TIMEZONE);
}

const FollowInputSchema = z.object({ organizationId: UuidSchema, slug: SlugSchema });

export const followBusiness = defineAction(
  FollowInputSchema,
  async ({ organizationId, slug }, { actor }): AsyncResult<FollowState> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    const result = await getPublicWrites().follow(ctx, organizationId);
    if (result.ok) expireTags(cacheTags.storefront(slug));
    return result;
  },
  { name: 'public.followBusiness' },
);

export const unfollowBusiness = defineAction(
  FollowInputSchema,
  async ({ organizationId, slug }, { actor }): AsyncResult<FollowState> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    const result = await getPublicWrites().unfollow(ctx, organizationId);
    if (result.ok) expireTags(cacheTags.storefront(slug));
    return result;
  },
  { name: 'public.unfollowBusiness' },
);

/** Remembers a search for the signed-in visitor's "recent searches"; a no-op when signed out. */
export const recordRecentSearch = defineAction(
  z.object({ query: z.string().trim().min(1).max(100) }),
  async ({ query }, { actor }): AsyncResult<void> => {
    const ctx = await signedIn(actor);
    if (!ctx) return ok(undefined);
    return getPublicWrites().recordRecentSearch(ctx, query);
  },
  { name: 'public.recordRecentSearch' },
);

export const submitQrClaim = defineAction(
  QrClaimSchema,
  async ({ payload }, { actor }): AsyncResult<ClaimReceipt> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    return getPublicWrites().submitQrClaim(ctx, payload);
  },
  { name: 'public.submitQrClaim' },
);

/** Structure first (the form's schema checks the date against the claimant's own "today"). */
const InvoiceClaimShape = invoiceClaimSchema('2000-01-01').omit({ invoiceDate: true }).extend({
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const submitInvoiceClaim = defineAction(
  InvoiceClaimShape,
  async (input, { actor }): AsyncResult<ClaimReceipt> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    const checked = invoiceClaimSchema(claimToday()).safeParse(input);
    if (!checked.success) return err(CommonErrors.ValidationFailed({ field: 'invoiceDate', reason: 'date out of range' }));
    return getPublicWrites().submitInvoiceClaim(ctx, checked.data);
  },
  { name: 'public.submitInvoiceClaim' },
);

const UploadClaimShape = uploadClaimSchema('2000-01-01').omit({ invoiceDate: true }).extend({
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const submitUploadClaim = defineAction(
  UploadClaimShape,
  async (input, { actor }): AsyncResult<ClaimReceipt> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    const checked = uploadClaimSchema(claimToday()).safeParse(input);
    if (!checked.success) return err(CommonErrors.ValidationFailed({ field: 'invoiceDate', reason: 'date out of range' }));
    return getPublicWrites().submitUploadClaim(ctx, checked.data);
  },
  { name: 'public.submitUploadClaim' },
);

export const postReview = defineAction(
  z.object({
    organizationId: UuidSchema,
    productId: UuidSchema.nullable(),
    slug: SlugSchema,
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().max(120).nullable(),
    body: z.string().trim().max(2000).nullable(),
  }),
  async ({ slug, ...command }, { actor }): AsyncResult<{ readonly reviewId: string }> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    const result = await getPublicWrites().postReview(ctx, {
      ...command,
      title: command.title || null,
      body: command.body || null,
    });
    if (result.ok) {
      expireTags(cacheTags.org(command.organizationId), cacheTags.storefront(slug));
      if (command.productId) expireTags(cacheTags.product(command.productId));
    }
    return result;
  },
  { name: 'public.postReview' },
);

export const placeOrder = defineAction(
  z.object({
    businessSlug: SlugSchema,
    lines: z
      .array(
        z.object({
          productId: UuidSchema,
          variantId: z.string().min(1).max(64).nullable(),
          quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
        }),
      )
      .min(1)
      .max(CART_MAX_LINES),
    fulfilment: z.enum(['pickup', 'delivery']),
    note: z.string().trim().max(500).nullable(),
    payOnline: z.boolean(),
  }),
  async (command, { actor }): AsyncResult<OrderReceipt> => {
    const ctx = await signedIn(actor);
    if (!ctx) return err(CommonErrors.Unauthenticated({}));
    return getPublicWrites().placeOrder(ctx, { ...command, note: command.note || null });
  },
  { name: 'public.placeOrder' },
);
