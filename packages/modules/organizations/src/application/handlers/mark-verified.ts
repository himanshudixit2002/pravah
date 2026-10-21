import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type OrganizationsDeps } from '../deps';

type Deps = Pick<OrganizationsDeps, 'organizations'>;

/**
 * `verified_at` is a protected column that profile saves never write, so the stamp goes through
 * the repository's worker-side method (`org_set_verified` on Supabase), not `save`.
 */
async function setVerifiedAt(deps: Deps, organizationId: string, at: string): AsyncResult<void> {
  const id = asId<'OrganizationId'>(organizationId);
  const found = await deps.organizations.findById(id);
  if (!found.ok) return found;
  if (found.value === null) return err(OrganizationErrors.OrganizationNotFound({ organizationId }));
  if (found.value.isVerified) return ok();
  const stamped = await deps.organizations.markVerified(id, new Date(at));
  return stamped.ok ? ok() : stamped;
}

/** platform-admin publishes `OrganizationVerified`; we stamp `verified_at`. */
export function markVerifiedHandler(deps: Deps): EventHandler<'OrganizationVerified'> {
  return defineHandler({
    name: 'organizations.markVerified',
    event: 'OrganizationVerified',
    handle: (event) => setVerifiedAt(deps, event.payload.organizationId, event.payload.verifiedAt),
  });
}

/** `VerificationDecided` with `approved` also verifies; rejections only matter to the request row. */
export function applyVerificationDecisionHandler(deps: Deps): EventHandler<'VerificationDecided'> {
  return defineHandler({
    name: 'organizations.applyVerificationDecision',
    event: 'VerificationDecided',
    handle: (event) =>
      event.payload.decision === 'approved'
        ? setVerifiedAt(deps, event.payload.organizationId, event.payload.decidedAt)
        : Promise.resolve(ok()),
  });
}
