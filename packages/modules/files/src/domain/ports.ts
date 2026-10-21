import { type AsyncResult, type OrganizationId, type Page, type PageRequest } from '@pravah/kernel';
import { type StoredFile } from './file';
import { type ImageTransform } from './image-transform';
import { type FileId, type FilePurpose, type ObjectRef, type StorageBucket } from './types';

/** A signed upload target the client PUTs bytes to. */
export interface UploadTarget {
  readonly url: string;
  readonly token: string;
  readonly bucket: StorageBucket;
  readonly path: string;
  readonly contentType: string;
  readonly maxBytes: number;
  readonly expiresAt: Date;
}

/** What storage knows about an object after the client uploaded it. */
export interface StoredObjectInfo {
  /** `null` when storage did not report a size; the client-reported size is used instead. */
  readonly sizeBytes: number | null;
  readonly contentType: string | null;
  readonly checksum: string | null;
}

export interface SignedUrl {
  readonly url: string;
  readonly expiresAt: Date;
}

/**
 * Port over object storage. Implemented by `SupabaseFileStorage` (Supabase Storage) and
 * `InMemoryFileStorage` (tests, demo). Rows live in `FileRepository`; this port only moves bytes and URLs.
 */
export interface FileStorage {
  createUploadUrl(
    bucket: StorageBucket,
    path: string,
    contentType: string,
    maxBytes: number,
  ): AsyncResult<UploadTarget>;
  /** Confirms the bytes exist and reports what storage recorded; `FileErrors.ObjectMissing` otherwise. */
  finalizeUpload(ref: ObjectRef): AsyncResult<StoredObjectInfo>;
  getSignedUrl(
    ref: ObjectRef,
    expiresInSeconds: number,
    transform?: ImageTransform,
  ): AsyncResult<SignedUrl>;
  /** Pure: public URLs are derived from the project URL, bucket and path. */
  getPublicUrl(ref: ObjectRef, transform?: ImageTransform): string;
  /** Idempotent: deleting a missing object succeeds. */
  delete(ref: ObjectRef): AsyncResult<void>;
  copy(from: ObjectRef, to: ObjectRef): AsyncResult<void>;
}

export interface OwnerFilesQuery {
  readonly organizationId: OrganizationId;
  readonly ownerType: string;
  readonly ownerId: string;
  readonly purpose?: FilePurpose | undefined;
  /** Deleted files are hidden unless asked for. */
  readonly includeDeleted?: boolean | undefined;
  readonly page: PageRequest;
}

/**
 * Port over the `files` table. `finalize` is the unit of work that flips a row to `ready` and records the
 * `FileUploaded` event atomically (SQL function in Supabase, publisher call in memory).
 */
export interface FileRepository {
  insert(file: StoredFile): AsyncResult<void>;
  findById(id: FileId): AsyncResult<StoredFile | null>;
  finalize(file: StoredFile): AsyncResult<StoredFile>;
  /** Optimistic concurrency on `version`; a stale file returns `CommonErrors.Conflict`. */
  save(file: StoredFile): AsyncResult<StoredFile>;
  listForOwner(query: OwnerFilesQuery): AsyncResult<Page<StoredFile>>;
  /** Bytes of organization-owned pending and ready files. */
  quotaUsed(organizationId: OrganizationId): AsyncResult<number>;
  /** Soft-deleted files whose grace period has passed, oldest first. */
  listDeletedBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]>;
  /** Hard-deletes rows the purge job has already removed from storage. Returns the count removed. */
  remove(ids: readonly FileId[]): AsyncResult<number>;
}

/**
 * Port: strips EXIF/XMP/IPTC from an original before it is stored. The web composition uses the no-op
 * adapter because browsers upload straight to storage; Supabase image transforms already drop metadata
 * from every derived image. TODO(later-exif-strip-edge): a server-side adapter for originals.
 */
export interface MetadataStripper {
  strip(bytes: Uint8Array, contentType: string): AsyncResult<Uint8Array>;
}

/** Port: how many bytes an organization may store; `null` means unlimited. */
export interface StorageQuotaPolicy {
  limitBytes(organizationId: OrganizationId): Promise<number | null>;
}
