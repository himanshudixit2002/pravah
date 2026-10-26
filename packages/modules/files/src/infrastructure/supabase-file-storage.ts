import { err, ok, type AsyncResult, type Clock } from '@pravah/kernel';
import {
  asStorageClientLike,
  type FilesStorageClient,
  type FilesStorageClientLike,
  type StorageTransformLike,
} from './supabase-client';
import { mapStorageError } from './supabase-errors';
import { FileErrors } from '../domain/errors';
import { type ImageTransform } from '../domain/image-transform';
import {
  type FileStorage,
  type SignedUrl,
  type StoredObjectInfo,
  type UploadTarget,
} from '../domain/ports';
import { isValidStoragePath } from '../domain/storage-path';
import { type ObjectRef, type StorageBucket } from '../domain/types';

/** Supabase signs upload URLs for two hours; the API does not let callers choose. */
export const SUPABASE_UPLOAD_URL_TTL_SECONDS = 2 * 60 * 60;

function toSupabaseTransform(transform: ImageTransform): StorageTransformLike {
  const out: StorageTransformLike = {};
  if (transform.width !== undefined) out.width = transform.width;
  if (transform.height !== undefined) out.height = transform.height;
  if (transform.resize !== undefined) out.resize = transform.resize;
  if (transform.quality !== undefined) out.quality = transform.quality;
  if (transform.format !== undefined) out.format = transform.format;
  return out;
}

/**
 * `FileStorage` over Supabase Storage. Construct it with the service-role client (server-only): the
 * `private-docs` bucket has no read policy, so only the service role can sign its download URLs and read
 * its objects' metadata. The use cases have already checked the caller and written the row under RLS
 * before they ask for a URL. Buckets `public-media` and `private-docs` are created by the migration;
 * bucket-level MIME and size limits back up the application matrix. Per-request `maxBytes` cannot be
 * attached to a Supabase signed upload URL, so `FinalizeUpload` (and `files_finalize`) re-check the size
 * storage actually holds.
 */
export class SupabaseFileStorage implements FileStorage {
  private readonly client: FilesStorageClientLike;

  constructor(
    client: FilesStorageClient,
    private readonly clock: Clock,
  ) {
    this.client = asStorageClientLike(client);
  }

  async createUploadUrl(
    bucket: StorageBucket,
    path: string,
    contentType: string,
    maxBytes: number,
  ): AsyncResult<UploadTarget> {
    if (!isValidStoragePath(path)) return err(FileErrors.InvalidPath({ path }));
    const { data, error } = await this.client.storage.from(bucket).createSignedUploadUrl(path);
    if (error !== null || data === null) {
      return err(mapStorageError(error ?? { message: 'no upload url returned' }, { bucket, path }));
    }
    return ok({
      url: data.signedUrl,
      token: data.token,
      bucket,
      path,
      contentType,
      maxBytes,
      expiresAt: new Date(this.clock.now().getTime() + SUPABASE_UPLOAD_URL_TTL_SECONDS * 1000),
    });
  }

  async finalizeUpload(ref: ObjectRef): AsyncResult<StoredObjectInfo> {
    const { data, error } = await this.client.storage.from(ref.bucket).info(ref.path);
    if (error !== null || data === null) {
      return err(mapStorageError(error ?? { message: 'object not found' }, { ...ref }));
    }
    return ok({
      sizeBytes: data.size ?? null,
      contentType: data.contentType ?? null,
      checksum: data.etag === undefined ? null : data.etag.replace(/"/g, ''),
    });
  }

  async getSignedUrl(
    ref: ObjectRef,
    expiresInSeconds: number,
    transform?: ImageTransform,
  ): AsyncResult<SignedUrl> {
    const { data, error } = await this.client.storage
      .from(ref.bucket)
      .createSignedUrl(
        ref.path,
        expiresInSeconds,
        transform === undefined ? undefined : { transform: toSupabaseTransform(transform) },
      );
    if (error !== null || data === null) {
      return err(mapStorageError(error ?? { message: 'no signed url returned' }, { ...ref }));
    }
    return ok({
      url: data.signedUrl,
      expiresAt: new Date(this.clock.now().getTime() + expiresInSeconds * 1000),
    });
  }

  getPublicUrl(ref: ObjectRef, transform?: ImageTransform): string {
    return this.client.storage
      .from(ref.bucket)
      .getPublicUrl(
        ref.path,
        transform === undefined ? undefined : { transform: toSupabaseTransform(transform) },
      ).data.publicUrl;
  }

  async delete(ref: ObjectRef): AsyncResult<void> {
    const { error } = await this.client.storage.from(ref.bucket).remove([ref.path]);
    return error === null ? ok() : err(mapStorageError(error, { ...ref }));
  }

  async copy(from: ObjectRef, to: ObjectRef): AsyncResult<void> {
    if (!isValidStoragePath(to.path)) return err(FileErrors.InvalidPath({ path: to.path }));
    const { error } = await this.client.storage
      .from(from.bucket)
      .copy(from.path, to.path, { destinationBucket: to.bucket });
    return error === null ? ok() : err(mapStorageError(error, { from, to }));
  }
}
