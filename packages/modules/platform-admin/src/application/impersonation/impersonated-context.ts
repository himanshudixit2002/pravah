import {
  asId,
  createActorContext,
  type ActorContext,
  type BranchId,
  type Clock,
  type Logger,
  type UserId,
} from '@pravah/kernel';
import { type ImpersonationGrantDto } from '../../contracts/impersonation';

/**
 * An `ActorContext` acting as the impersonated user, remembering who is really behind it. Use
 * cases see the target user (`actorId`) with that user's permissions; the impersonator never gets
 * platform-admin powers inside the viewed session.
 */
export interface ImpersonatedActorContext extends ActorContext {
  readonly impersonatorId: UserId;
  readonly impersonationSessionId: string;
  readonly impersonationExpiresAt: Date;
}

/** The target's access in the organization (organizations' `resolveMembership` output). */
export interface ImpersonatedAccess {
  readonly permissions: readonly string[] | '*';
  readonly branchIds: readonly BranchId[] | null;
}

export interface ImpersonatedContextOptions {
  readonly clock: Clock;
  readonly logger: Logger;
  readonly correlationId?: string | undefined;
}

/**
 * For the web app's `buildActorContext`: a validated grant (`ValidateImpersonationTokenUseCase`)
 * plus the target's membership becomes the request context. Log lines carry the impersonator and
 * session so every line of a viewed request is attributable.
 */
export function buildImpersonatedActorContext(
  grant: ImpersonationGrantDto,
  access: ImpersonatedAccess,
  options: ImpersonatedContextOptions,
): ImpersonatedActorContext {
  const permissions =
    access.permissions === '*' || access.permissions.includes('*')
      ? '*'
      : new Set(access.permissions);
  const logger = options.logger.child({
    actorId: grant.targetUserId,
    organizationId: grant.organizationId,
    impersonatorId: grant.adminUserId,
    impersonationSessionId: grant.sessionId,
    ...(options.correlationId === undefined ? {} : { correlationId: options.correlationId }),
  });
  const base = createActorContext({
    actorId: asId<'UserId'>(grant.targetUserId),
    organizationId: asId<'OrganizationId'>(grant.organizationId),
    permissions,
    branchIds: access.branchIds,
    isPlatformAdmin: false,
    ...(options.correlationId === undefined ? {} : { correlationId: options.correlationId }),
    clock: options.clock,
    logger,
  });
  return {
    ...base,
    impersonatorId: asId<'UserId'>(grant.adminUserId),
    impersonationSessionId: grant.sessionId,
    impersonationExpiresAt: new Date(grant.expiresAt),
  };
}

export function isImpersonatedContext(ctx: ActorContext): ctx is ImpersonatedActorContext {
  return (
    'impersonatorId' in ctx &&
    typeof (ctx as { impersonatorId?: unknown }).impersonatorId === 'string'
  );
}
