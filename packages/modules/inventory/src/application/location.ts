import { asId, type BranchId } from '@pravah/kernel';

/** Optional location ids from contracts: undefined and null both mean "the default branch". */
export function optionalLocation(id: string | null | undefined): BranchId | null {
  return id === undefined || id === null ? null : asId<'BranchId'>(id);
}
