import { defineHandler } from '@pravah/events';
import { ok } from '@pravah/kernel';
import {
  customerUser,
  done,
  membersWith,
  organizationName,
  orgId,
  tracing,
  type HandlerDeps,
} from './support';

/** Business members who can review claims hear about every new one. */
export function createClaimSubmittedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.claim-submitted',
    event: 'ClaimSubmitted',
    async handle(event) {
      const p = event.payload;
      const reviewers = await membersWith(deps, p.organizationId, 'claim.review');
      if (!reviewers.ok) return reviewers;
      return done(
        await deps.service.notify({
          templateKey: 'claim.submitted',
          params: {
            claimId: p.claimId,
            organizationId: p.organizationId,
            requiresReview: p.requiresReview,
            riskScore: p.riskScore,
            method: p.method,
          },
          userIds: reviewers.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `claim.submitted:${p.claimId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

export function createClaimApprovedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.claim-approved',
    event: 'ClaimApproved',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'claim.approved',
          params: { claimId: p.claimId, organizationName: name.value, rewardSummary: null },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `claim.approved:${p.claimId}`,
          ...tracing(event),
        }),
      );
    },
  });
}

/** A rejection always carries its reason. */
export function createClaimRejectedHandler(deps: HandlerDeps) {
  return defineHandler({
    name: 'notifications.claim-rejected',
    event: 'ClaimRejected',
    async handle(event) {
      const p = event.payload;
      const user = await customerUser(deps, p.customerId);
      if (!user.ok) return user;
      if (user.value === null) return ok();
      const name = await organizationName(deps, p.organizationId);
      if (!name.ok) return name;
      return done(
        await deps.service.notify({
          templateKey: 'claim.rejected',
          params: { claimId: p.claimId, organizationName: name.value, reason: p.reason },
          userId: user.value,
          organizationId: orgId(p.organizationId),
          dedupeKey: `claim.rejected:${p.claimId}`,
          ...tracing(event),
        }),
      );
    },
  });
}
