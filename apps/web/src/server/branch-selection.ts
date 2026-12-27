import 'server-only';
import { cookies } from 'next/headers';

/**
 * The branch a member chose to view in the dashboard (a view filter, not a permission: branch
 * scoping of permissions comes from the membership and RLS). One cookie per organization.
 */
export function branchCookieName(organizationId: string): string {
  return `pravah.branch.${organizationId}`;
}

export const BRANCH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

/** The selected branch id, or null for "all branches"; ids not in `allowed` are ignored. */
export async function getSelectedBranchId(
  organizationId: string,
  allowed: readonly string[],
): Promise<string | null> {
  const value = (await cookies()).get(branchCookieName(organizationId))?.value;
  return value && allowed.includes(value) ? value : null;
}
