import { CommonErrors, err, ok, type Result } from '@pravah/kernel';

/**
 * Account lifecycle. Deletion is soft and reversible for `DELETION_GRACE_DAYS`; after that a
 * worker finalises it (anonymise the profile, revoke sessions, soft-delete the auth user).
 */
export type ProfileStatus = 'active' | 'deletion_scheduled' | 'deleted';
export type ProfileEvent = 'request_deletion' | 'cancel_deletion' | 'finalize_deletion';

export const DELETION_GRACE_DAYS = 30;

export const PROFILE_TRANSITIONS: Readonly<
  Record<ProfileStatus, Readonly<Partial<Record<ProfileEvent, ProfileStatus>>>>
> = {
  active: { request_deletion: 'deletion_scheduled' },
  deletion_scheduled: { cancel_deletion: 'active', finalize_deletion: 'deleted' },
  deleted: {},
};

export function canTransitionProfile(from: ProfileStatus, event: ProfileEvent): boolean {
  return PROFILE_TRANSITIONS[from][event] !== undefined;
}

export function transitionProfile(from: ProfileStatus, event: ProfileEvent): Result<ProfileStatus> {
  const next = PROFILE_TRANSITIONS[from][event];
  return next === undefined
    ? err(CommonErrors.InvalidStateTransition({ from, event, entity: 'UserProfile' }))
    : ok(next);
}

/** When a scheduled deletion becomes final. */
export function deletionScheduledFor(deletionRequestedAt: Date): Date {
  return new Date(deletionRequestedAt.getTime() + DELETION_GRACE_DAYS * 86_400_000);
}
