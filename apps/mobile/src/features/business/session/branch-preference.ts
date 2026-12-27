import { type BranchDto } from '@pravah/organizations';
import { type KeyValueStorage } from '@/lib/key-value-storage';
import { BUSINESS_STORAGE_KEYS, readUserSlice, writeUserSlice } from '../data/business-storage';

/**
 * The branch the counter works for: the remembered one while it is still open and visible to the
 * member, otherwise the organization's default branch, otherwise the first one listed. Inactive
 * branches take no new sales.
 */
export function chooseBranch(
  branches: readonly BranchDto[],
  preferredId: string | null,
): BranchDto | null {
  const open = branches.filter((branch) => branch.isActive);
  return (
    open.find((branch) => branch.id === preferredId) ??
    open.find((branch) => branch.isDefault) ??
    open[0] ??
    null
  );
}

export async function readPreferredBranch(
  storage: KeyValueStorage,
  userId: string,
  organizationId: string,
): Promise<string | null> {
  const slice = await readUserSlice(storage, BUSINESS_STORAGE_KEYS.branch, userId);
  const value = slice[organizationId];
  return typeof value === 'string' ? value : null;
}

export async function writePreferredBranch(
  storage: KeyValueStorage,
  userId: string,
  organizationId: string,
  branchId: string,
): Promise<void> {
  const slice = await readUserSlice(storage, BUSINESS_STORAGE_KEYS.branch, userId);
  await writeUserSlice(storage, BUSINESS_STORAGE_KEYS.branch, userId, {
    ...slice,
    [organizationId]: branchId,
  });
}
