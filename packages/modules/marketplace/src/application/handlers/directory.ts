import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult } from '@pravah/kernel';
import { type RefreshOptions } from '../../domain/ports';
import { readPlanFlags } from '../access';
import { type MarketplaceDeps } from '../deps';

type Deps = Pick<MarketplaceDeps, 'directory' | 'entitlements'>;

/**
 * Rebuilds the directory row (and the business's search document) from the current sources. A
 * refresh is a recomputation, so redelivered or reordered events land on the same row.
 */
async function refresh(
  deps: Deps,
  organizationId: string,
  options: RefreshOptions = {},
): AsyncResult<void> {
  const refreshed = await deps.directory.refresh(asId<'OrganizationId'>(organizationId), options);
  return refreshed.ok ? ok() : refreshed;
}

async function refreshWithPlan(deps: Deps, organizationId: string): AsyncResult<void> {
  const plan = await readPlanFlags(deps.entitlements, asId<'OrganizationId'>(organizationId));
  return refresh(deps, organizationId, { plan });
}

/** A new tenant gets its (unlisted until active) row and the plan flags it registered with. */
export function organizationCreatedHandler(deps: Deps): EventHandler<'OrganizationCreated'> {
  return defineHandler({
    name: 'marketplace.organizationCreated',
    event: 'OrganizationCreated',
    handle: (event) => refreshWithPlan(deps, event.payload.organizationId),
  });
}

/** Plan changes move priority placement and the custom theme (Pro features). */
export function subscriptionChangedHandler(deps: Deps): EventHandler<'SubscriptionChanged'> {
  return defineHandler({
    name: 'marketplace.subscriptionChanged',
    event: 'SubscriptionChanged',
    handle: (event) => refreshWithPlan(deps, event.payload.organizationId),
  });
}

/**
 * The verified badge. organizations stamps `verified_at` from the same event in its own handler,
 * which may run after this one, so the decision is passed along explicitly.
 */
export function organizationVerifiedHandler(deps: Deps): EventHandler<'OrganizationVerified'> {
  return defineHandler({
    name: 'marketplace.organizationVerified',
    event: 'OrganizationVerified',
    handle: (event) => refresh(deps, event.payload.organizationId, { verified: true }),
  });
}

export function verificationDecidedHandler(deps: Deps): EventHandler<'VerificationDecided'> {
  return defineHandler({
    name: 'marketplace.verificationDecided',
    event: 'VerificationDecided',
    handle: (event) =>
      event.payload.decision === 'approved'
        ? refresh(deps, event.payload.organizationId, { verified: true })
        : Promise.resolve(ok()),
  });
}

/** Suspended businesses leave the marketplace at once; reactivated ones come back. */
export function organizationSuspendedHandler(deps: Deps): EventHandler<'OrganizationSuspended'> {
  return defineHandler({
    name: 'marketplace.organizationSuspended',
    event: 'OrganizationSuspended',
    handle: (event) => refresh(deps, event.payload.organizationId),
  });
}

export function organizationReactivatedHandler(
  deps: Deps,
): EventHandler<'OrganizationReactivated'> {
  return defineHandler({
    name: 'marketplace.organizationReactivated',
    event: 'OrganizationReactivated',
    handle: (event) => refresh(deps, event.payload.organizationId),
  });
}

/** A new branch is a new location on the storefront map. */
export function branchCreatedHandler(deps: Deps): EventHandler<'BranchCreated'> {
  return defineHandler({
    name: 'marketplace.branchCreated',
    event: 'BranchCreated',
    handle: (event) => refresh(deps, event.payload.organizationId),
  });
}
