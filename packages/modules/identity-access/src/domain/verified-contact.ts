import { err, ok, type Result } from '@pravah/kernel';
import { IdentityErrors } from './errors';
import { type UserProfile } from './user-profile';

/** The contact details a user has proven they control. At least one is always present. */
export interface VerifiedContact {
  readonly email: string | null;
  readonly phone: string | null;
}

/**
 * Rule used by the customers module before linking a user to a business's customer record: a
 * match on an unverified phone or email must never expose another person's purchase history.
 */
export function requireVerifiedContact(profile: UserProfile): Result<VerifiedContact> {
  if (profile.status === 'deleted') return err(IdentityErrors.AccountDeleted());
  const { email, phone, emailVerifiedAt, phoneVerifiedAt } = profile.props;
  const verifiedEmail = email !== null && emailVerifiedAt !== null ? email : null;
  const verifiedPhone = phone !== null && phoneVerifiedAt !== null ? phone : null;
  if (verifiedEmail === null && verifiedPhone === null) {
    return err(IdentityErrors.ContactNotVerified({ userId: profile.id }));
  }
  return ok({ email: verifiedEmail, phone: verifiedPhone });
}
