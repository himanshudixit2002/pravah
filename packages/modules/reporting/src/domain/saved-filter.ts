import {
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { ReportingErrors } from './errors';
import { type SavedFilterId } from './ids';

export const FILTER_NAME_MAX = 80;

/** A user's named set of parameters for one report ("This month, Andheri branch"). */
export interface SavedFilter {
  readonly id: SavedFilterId;
  readonly organizationId: OrganizationId;
  readonly userId: UserId;
  readonly reportId: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly createdAt: Date;
}

export function validateFilterName(raw: string): Result<string, DomainError> {
  const name = raw.trim();
  return name.length === 0 || name.length > FILTER_NAME_MAX
    ? err(ReportingErrors.FilterNameInvalid({ length: name.length }))
    : ok(name);
}
