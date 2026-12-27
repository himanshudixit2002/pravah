import 'server-only';
import {
  buildActorContext as buildIdentityActorContext,
  type AuthSession,
  type MembershipSnapshot,
} from '@pravah/identity-access';
import { asId, type ActorContext, type BranchId, type OrganizationId } from '@pravah/kernel';
import { type OrganizationDto, type ResolvedMembership } from '@pravah/organizations';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getContainer } from './container';
import { CORRELATION_ID_HEADER } from './security/request-headers';
import { getSession, requireUser } from './session';

/** Who is acting in this request, with the organization in the URL resolved. */
export interface RequestActor {
  readonly ctx: ActorContext;
  readonly session: AuthSession | null;
  readonly isPlatformAdmin: boolean;
  readonly organization: OrganizationDto | null;
  readonly membership: ResolvedMembership | null;
}

export interface OrgActor extends RequestActor {
  readonly session: AuthSession;
  readonly organization: OrganizationDto;
  readonly membership: ResolvedMembership;
}

/** Codes that mean "no such organization for you"; anything else is a real failure. */
const HIDDEN_ORGANIZATION_CODES = new Set(['ORG_NOT_FOUND', 'FORBIDDEN', 'VALIDATION_FAILED']);

export function toMembershipSnapshot(
  organizationId: string,
  membership: ResolvedMembership,
): MembershipSnapshot {
  return {
    organizationId: asId<'OrganizationId'>(organizationId) satisfies OrganizationId,
    roleKey: membership.roleKey,
    permissions: membership.permissions === '*' ? ['*'] : membership.permissions,
    branchIds:
      membership.branchIds === null
        ? null
        : membership.branchIds.map((id) => asId<'BranchId'>(id) satisfies BranchId),
    status: membership.status,
  };
}

/**
 * Builds the actor once per request and slug (`React.cache`): session → platform-admin flag →
 * organization by slug (membership required) → `resolveMembership` → identity-access's
 * `buildActorContext`, which yields the `ActorContext` every use case receives.
 */
const resolveActor = cache(async (orgSlug: string | null): Promise<RequestActor> => {
  const [container, session, headerStore] = await Promise.all([
    getContainer(),
    getSession(),
    headers(),
  ]);
  const { platform, identity, organizations } = container;
  const options = {
    clock: platform.clock,
    logger: platform.logger,
    correlationId: headerStore.get(CORRELATION_ID_HEADER) ?? undefined,
  };
  const anonymous: RequestActor = {
    ctx: buildIdentityActorContext(session, null, options),
    session,
    isPlatformAdmin: false,
    organization: null,
    membership: null,
  };
  if (!session) return anonymous;

  const admin = await identity.module.isPlatformAdmin.execute({}, anonymous.ctx);
  if (!admin.ok) throw new Error(`platform admin lookup failed: ${admin.error.code}`);
  const signedIn: RequestActor = {
    ...anonymous,
    ctx: buildIdentityActorContext(session, null, { ...options, isPlatformAdmin: admin.value }),
    isPlatformAdmin: admin.value,
  };
  if (orgSlug === null) return signedIn;

  const organization = await organizations.queries.getOrganizationBySlug.execute(
    { slug: orgSlug },
    signedIn.ctx,
  );
  if (!organization.ok) {
    if (HIDDEN_ORGANIZATION_CODES.has(organization.error.code)) return signedIn;
    throw new Error(`organization lookup failed: ${organization.error.code}`);
  }
  const membership = await organizations.resolveMembership(
    session.user.id,
    asId(organization.value.id),
  );
  if (!membership.ok) throw new Error(`membership lookup failed: ${membership.error.code}`);
  if (membership.value === null) return { ...signedIn, organization: organization.value };
  return {
    ...signedIn,
    ctx: buildIdentityActorContext(
      session,
      toMembershipSnapshot(organization.value.id, membership.value),
      { ...options, isPlatformAdmin: admin.value },
    ),
    organization: organization.value,
    membership: membership.value,
  };
});

export function getRequestActor(orgSlug?: string): Promise<RequestActor> {
  return resolveActor(orgSlug ?? null);
}

/** The `ActorContext` for use cases; anonymous when signed out, organization-scoped with a slug. */
export async function buildActorContext(orgSlug?: string): Promise<ActorContext> {
  return (await getRequestActor(orgSlug)).ctx;
}

/** Signed in, or redirected to sign-in (returning to `returnTo`). */
export async function requireSignedInActor(
  returnTo: string,
): Promise<RequestActor & { readonly session: AuthSession }> {
  const session = await requireUser(returnTo);
  const actor = await getRequestActor();
  return { ...actor, session };
}

/**
 * An active member of the organization in the URL. Signed-out visitors go to sign-in; everyone
 * else who is not an active member sees a 404, so slugs cannot be used to probe for tenants.
 */
export async function requireOrgActor(orgSlug: string): Promise<OrgActor> {
  const session = await requireUser(`/app/${orgSlug}`);
  const actor = await getRequestActor(orgSlug);
  if (!actor.organization || !actor.membership || actor.membership.status !== 'active') {
    notFound();
  }
  return {
    ...actor,
    session,
    organization: actor.organization,
    membership: actor.membership,
  };
}

/** Platform admins only; everyone else gets a 404 so the console's existence is not revealed. */
export async function requirePlatformAdmin(): Promise<
  RequestActor & { readonly session: AuthSession }
> {
  const actor = await requireSignedInActor('/admin');
  if (!actor.isPlatformAdmin) notFound();
  return actor;
}
