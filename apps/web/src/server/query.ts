import 'server-only';
import { type PlanDto } from '@pravah/billing-plans';
import { type FileUrlDto, type ImageTransformInput } from '@pravah/files';
import {
  createActorContext,
  type ActorContext,
  type AsyncResult,
  type DomainError,
} from '@pravah/kernel';
import { type PublicProfileDto } from '@pravah/organizations';
import { cacheLife, cacheTag } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { signInPathFor } from '@/lib/routing/redirect';
import { requireOrgActor, requireSignedInActor, type OrgActor, type RequestActor } from './actor';
import { cacheTags } from './cache-tags';
import { getContainer, getPublicContainer, type Container } from './container';

/**
 * Data access for pages, in two flavours:
 *
 * - Public data (`getPublic*`): `'use cache'` functions on the anon-only public container, tagged
 *   per `src/lib/cache-tags.ts` and revalidated with `expireTags`/`refreshTags` after writes. They
 *   never read cookies or headers, so they are shared by every visitor.
 * - Tenant and personal data (`tenantQuery`, `userQuery`): uncached, per request, through the
 *   user's RLS session. They resolve the actor themselves and turn domain errors into the right
 *   response (sign-in, 404, error boundary).
 */

/** A failed read that is neither "not found" nor "not allowed": rendered by the nearest error.tsx. */
export class QueryFailedError extends Error {
  constructor(readonly code: string) {
    super(`query failed: ${code}`);
    this.name = 'QueryFailedError';
  }
}

const NOT_FOUND_CODES = new Set(['NOT_FOUND', 'ORG_NOT_FOUND', 'VALIDATION_FAILED']);

function anonymousContext(): ActorContext {
  const { platform } = getPublicContainer();
  return createActorContext({ clock: platform.clock, logger: platform.logger });
}

/** The storefront header of a business: active organizations only, public columns only. */
export async function getPublicBusinessProfile(slug: string): Promise<PublicProfileDto | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag(cacheTags.storefront(slug));
  const result = await getPublicContainer().organizations.queries.getPublicProfile.execute({
    slug,
  });
  if (result.ok) {
    cacheTag(cacheTags.org(result.value.id));
    return result.value;
  }
  if (NOT_FOUND_CODES.has(result.error.code)) return null;
  throw new QueryFailedError(result.error.code);
}

/** Public plans for the pricing page and upgrade prompts. */
export async function getPublicPlans(): Promise<PlanDto[]> {
  'use cache';
  cacheLife('hours');
  cacheTag(cacheTags.plans());
  const result = await getPublicContainer().billing.listPlans.execute({}, anonymousContext());
  if (result.ok) return result.value;
  throw new QueryFailedError(result.error.code);
}

/**
 * URL of a public, ready file (logos, product and prize images), optionally transformed. Public
 * URLs never expire, so they are cached for hours; private files never resolve here.
 */
export async function getPublicFileUrl(
  fileId: string,
  transform?: ImageTransformInput,
): Promise<FileUrlDto | null> {
  'use cache';
  cacheLife('hours');
  const result = await getPublicContainer().files.getFileUrl.execute(
    { fileId, ...(transform ? { transform } : {}) },
    anonymousContext(),
  );
  if (result.ok) return result.value;
  return null;
}

export interface TenantScope {
  readonly container: Container;
  readonly actor: OrgActor;
  readonly ctx: ActorContext;
}

function failOnError(error: DomainError, returnTo: string): never {
  if (error.code === 'UNAUTHENTICATED' || error.code === 'IDENTITY_SESSION_MISSING') {
    redirect(signInPathFor(returnTo));
  }
  if (error.code === 'FORBIDDEN' || NOT_FOUND_CODES.has(error.code)) notFound();
  throw new QueryFailedError(error.code);
}

/**
 * Runs an organization-scoped read for an active member of `orgSlug` (404 for anyone else).
 * Permission failures render as 404 too, so a page never reveals records its viewer may not see.
 */
export async function tenantQuery<T>(
  orgSlug: string,
  run: (scope: TenantScope) => AsyncResult<T>,
): Promise<T> {
  const [container, actor] = await Promise.all([getContainer(), requireOrgActor(orgSlug)]);
  const result = await run({ container, actor, ctx: actor.ctx });
  if (result.ok) return result.value;
  return failOnError(result.error, `/app/${orgSlug}`);
}

export interface UserScope {
  readonly container: Container;
  readonly actor: RequestActor;
  readonly ctx: ActorContext;
}

/** Runs a read on the signed-in user's own data (account pages); signed-out visitors go to sign-in. */
export async function userQuery<T>(
  returnTo: string,
  run: (scope: UserScope) => AsyncResult<T>,
): Promise<T> {
  const [container, actor] = await Promise.all([getContainer(), requireSignedInActor(returnTo)]);
  const result = await run({ container, actor, ctx: actor.ctx });
  if (result.ok) return result.value;
  return failOnError(result.error, returnTo);
}
