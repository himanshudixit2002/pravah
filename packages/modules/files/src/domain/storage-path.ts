import { type OrganizationId, type UserId } from '@pravah/kernel';
import { type FileId, type FileOwnership, type FilePurpose } from './types';

export const STORAGE_PATH_MAX_LENGTH = 512;
/** Folder name under which user-owned objects live; organization objects start with the organization id. */
export const USER_PATH_PREFIX = 'users';

const SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface StoragePathInput {
  readonly ownership: FileOwnership;
  readonly organizationId: OrganizationId | null;
  readonly ownerUserId: UserId | null;
  readonly purpose: FilePurpose;
  readonly fileId: FileId;
  readonly extension: string;
}

/**
 * `<organizationId>/<purpose>/<fileId>.<ext>` for organization files and
 * `users/<userId>/<purpose>/<fileId>.<ext>` for user files. The file id keeps every path unique and the
 * leading folder lets storage policies find the owner without a join.
 */
export function buildStoragePath(input: StoragePathInput): string {
  const root =
    input.ownership === 'user'
      ? `${USER_PATH_PREFIX}/${input.ownerUserId ?? 'anonymous'}`
      : (input.organizationId ?? 'shared');
  return `${root}/${input.purpose}/${input.fileId}.${input.extension}`;
}

/** Relative, no traversal, safe characters only. Storage keys are opaque to users, so strictness costs nothing. */
export function isValidStoragePath(path: string): boolean {
  if (path.length === 0 || path.length > STORAGE_PATH_MAX_LENGTH) return false;
  const segments = path.split('/');
  return segments.every((segment) => segment !== '..' && SEGMENT_PATTERN.test(segment));
}
