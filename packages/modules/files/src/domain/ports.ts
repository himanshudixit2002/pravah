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

/** A signed, expiring download URL. */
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

/**
 * What anyone may learn about a public, ready file: enough to build its URL and size an `<img>`, nothing
 * about the tenant or the uploader. Served by a lookup that never exposes the row itself.
 */
export interface PublicFileRef {
  readonly id: FileId;
  readonly ref: ObjectRef;
  readonly contentType: string;
  readonly width: number | null;
  readonly height: number | null;
}

/** One page of the files attached to one entity of an organization. */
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
  /** The row, or `null` when it does not exist or the caller may not read it (RLS in Supabase). */
  findById(id: FileId): AsyncResult<StoredFile | null>;
  /**
   * The public fields of a `public`, `ready`, not deleted file, for any caller including anonymous ones;
   * `null` for every other file. Rows stay private to their tenant (`files_public_ref` in SQL).
   */
  findPublicRef(id: FileId): AsyncResult<PublicFileRef | null>;
  finalize(file: StoredFile): AsyncResult<StoredFile>;
  /**
   * Persists an attach or a soft delete, with optimistic concurrency on `version` (a stale file returns
   * `CommonErrors.Conflict`). It never confirms an upload (that is `finalize`) nor revives a deleted
   * file: either returns `CommonErrors.InvalidStateTransition` (the write trigger in Supabase).
   */
  save(file: StoredFile): AsyncResult<StoredFile>;
  listForOwner(query: OwnerFilesQuery): AsyncResult<Page<StoredFile>>;
  /** Bytes of organization-owned pending and ready files. */
  quotaUsed(organizationId: OrganizationId): AsyncResult<number>;
  /** Soft-deleted files whose grace period has passed, oldest first. */
  listDeletedBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]>;
  /**
   * Upload intents still `pending` and created before `cutoff`, oldest first: the client never finalized,
   * so whatever bytes landed were never validated and the declared size still reserves quota.
   */
  listPendingBefore(cutoff: Date, limit: number): AsyncResult<readonly StoredFile[]>;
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
