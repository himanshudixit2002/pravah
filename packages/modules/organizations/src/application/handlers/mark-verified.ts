import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, err, ok, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors } from '../../domain/errors';
import { type OrganizationsDeps } from '../deps';

type Deps = Pick<OrganizationsDeps, 'organizations'>;

async function setVerifiedAt(deps: Deps, organizationId: string, at: string): AsyncResult<void> {
  const found = await deps.organizations.findById(asId<'OrganizationId'>(organizationId));
  if (!found.ok) return found;
  if (found.value === null) return err(OrganizationErrors.OrganizationNotFound({ organizationId }));
  if (found.value.isVerified) return ok();
  found.value.markVerified(new Date(at));
  const saved = await deps.organizations.save(found.value);
  return saved.ok ? ok() : saved;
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
