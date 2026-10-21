import {
  createActorContext,
  type ActorContext,
  type BranchId,
  type Clock,
  type Logger,
  type OrganizationId,
} from '@pravah/kernel';
import { type AuthSession } from '../domain/auth';

/** What the organizations module's `resolveMembership` returns for (user, organization). */
export interface MembershipSnapshot {
  readonly organizationId: OrganizationId;
  readonly roleKey: string;
  /** Permission keys from the role; `'*'` anywhere in the list means owner-level access. */
  readonly permissions: readonly string[];
  /** Null means every branch. */
  readonly branchIds: readonly BranchId[] | null;
  readonly status: 'invited' | 'active' | 'suspended';
}

export interface BuildActorContextOptions {
  readonly clock: Clock;
  readonly logger: Logger;
  /** Looked up with `IsPlatformAdminQuery`; defaults to false. */
  readonly isPlatformAdmin?: boolean | undefined;
  readonly correlationId?: string | undefined;
}

/**
 * Composition roots call this once per request: a Supabase session plus the membership for the
 * organization in the URL becomes the `ActorContext` every use case receives. A missing session is
 * an anonymous context; an inactive membership grants nothing (the user may still see their own
 * identity screens).
 */
export function buildActorContext(
  session: AuthSession | null,
  membership: MembershipSnapshot | null,
  options: BuildActorContextOptions,
): ActorContext {
  const actorId = session?.user.id ?? null;
  const active = actorId !== null && membership !== null && membership.status === 'active';
  const permissions = active
    ? membership.permissions.includes('*')
      ? '*'
      : new Set(membership.permissions)
    : new Set<string>();
  const logger = options.logger.child({
    actorId,
    organizationId: active ? membership.organizationId : null,
    ...(options.correlationId === undefined ? {} : { correlationId: options.correlationId }),
  });
  if (membership !== null && !active) {
    logger.warn('membership ignored while building actor context', {
      organizationId: membership.organizationId,
      status: membership.status,
      signedIn: actorId !== null,
    });
  }
  return createActorContext({
    actorId,
    organizationId: active ? membership.organizationId : null,
    permissions,
    branchIds: active ? membership.branchIds : null,
    isPlatformAdmin: actorId !== null && (options.isPlatformAdmin ?? false),
    ...(options.correlationId === undefined ? {} : { correlationId: options.correlationId }),
    clock: options.clock,
    logger,
  });
}
