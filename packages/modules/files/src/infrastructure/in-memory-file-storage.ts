import { CommonErrors, err, ok, type AsyncResult, type Clock, type Result } from '@pravah/kernel';
import { FileErrors } from '../domain/errors';
import { type ImageTransform, transformToQuery } from '../domain/image-transform';
import { ImageUrlBuilder, STORAGE_API_PREFIX } from '../domain/image-url';
import {
  type FileStorage,
  type SignedUrl,
  type StoredObjectInfo,
  type UploadTarget,
} from '../domain/ports';
import { isValidStoragePath } from '../domain/storage-path';
import { type ObjectRef, type StorageBucket } from '../domain/types';

/** Base of the URLs the in-memory storage hands out. */
export const IN_MEMORY_BASE_URL = 'https://files.local';
/** Lifetime of in-memory signed upload URLs (two hours, as Supabase). */
export const IN_MEMORY_UPLOAD_URL_TTL_SECONDS = 2 * 60 * 60;

/** An object held by the fake, including the bytes when the test supplied them. */
export interface InMemoryObject {
  readonly bytes: Uint8Array | null;
  readonly sizeBytes: number;
  readonly contentType: string;
  readonly checksum: string | null;
}

/** What a simulated client PUT carries. */
export interface UploadBody {
  readonly bytes?: Uint8Array | undefined;
  readonly sizeBytes?: number | undefined;
  readonly contentType?: string | undefined;
}

interface PendingUpload {
  readonly ref: ObjectRef;
  readonly contentType: string;
  readonly maxBytes: number;
  readonly expiresAt: Date;
}

interface Signature {
  readonly ref: ObjectRef;
  readonly expiresAt: Date;
}

/** Options of `InMemoryFileStorage`. */
export interface InMemoryFileStorageOptions {
  readonly baseUrl?: string;
  readonly uploadUrlTtlSeconds?: number;
}

/** FNV-1a over the bytes: a stable, dependency-free stand-in for storage's etag. */
export function fnv1a(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function keyOf(ref: ObjectRef): string {
  return `${ref.bucket}/${ref.path}`;
}

function tokenFrom(url: string): string | null {
  return /[?&]token=([^&]+)/.exec(url)?.[1] ?? null;
}

/**
 * Storage fake for tests and the demo. Signed upload and download URLs carry a token that expires
 * against the injected clock, so expiry handling is testable without a real storage service.
 */
export class InMemoryFileStorage implements FileStorage {
  private readonly objects = new Map<string, InMemoryObject>();
  private readonly uploads = new Map<string, PendingUpload>();
  private readonly signatures = new Map<string, Signature>();
  private readonly urls: ImageUrlBuilder;
  private readonly baseUrl: string;
  private readonly uploadTtlSeconds: number;
  private sequence = 0;

  constructor(
    private readonly clock: Clock,
    options: InMemoryFileStorageOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? IN_MEMORY_BASE_URL;
    this.uploadTtlSeconds = options.uploadUrlTtlSeconds ?? IN_MEMORY_UPLOAD_URL_TTL_SECONDS;
    this.urls = new ImageUrlBuilder({ projectUrl: this.baseUrl });
  }

  createUploadUrl(
    bucket: StorageBucket,
    path: string,
    contentType: string,
    maxBytes: number,
  ): AsyncResult<UploadTarget> {
    if (!isValidStoragePath(path)) return Promise.resolve(err(FileErrors.InvalidPath({ path })));
    const token = `upload-${++this.sequence}`;
    const expiresAt = new Date(this.clock.now().getTime() + this.uploadTtlSeconds * 1000);
    this.uploads.set(token, { ref: { bucket, path }, contentType, maxBytes, expiresAt });
    return Promise.resolve(
      ok({
        url: `${this.baseUrl}${STORAGE_API_PREFIX}/object/upload/sign/${bucket}/${path}?token=${token}`,
        token,
        bucket,
        path,
        contentType,
        maxBytes,
        expiresAt,
      }),
    );
  }

  /** Simulates the client's PUT against a signed upload URL (single use, expiring, size-capped). */
  upload(tokenOrUrl: string, body: UploadBody = {}): Result<void> {
    const token = tokenOrUrl.includes('token=') ? tokenFrom(tokenOrUrl) : tokenOrUrl;
    if (token === null) return err(CommonErrors.NotFound({ token: tokenOrUrl }));
    const intent = this.uploads.get(token);
    if (intent === undefined) return err(CommonErrors.NotFound({ token }));
    if (this.clock.now().getTime() > intent.expiresAt.getTime()) {
      this.uploads.delete(token);
      return err(FileErrors.SignedUrlExpired({ token, expiresAt: intent.expiresAt.toISOString() }));
    }
    const sizeBytes = body.bytes?.length ?? body.sizeBytes ?? 0;
    if (sizeBytes > intent.maxBytes) {
      return err(FileErrors.TooLarge({ sizeBytes, maxBytes: intent.maxBytes }));
    }
    this.objects.set(keyOf(intent.ref), {
      bytes: body.bytes ?? null,
      sizeBytes,
      contentType: body.contentType ?? intent.contentType,
      checksum: body.bytes === undefined ? null : fnv1a(body.bytes),
    });
    this.uploads.delete(token);
    return ok();
  }

  /** Seeds an object directly, bypassing the signed-URL dance. */
  putObject(ref: ObjectRef, object: Partial<InMemoryObject> & { contentType: string }): void {
    const bytes = object.bytes ?? null;
    this.objects.set(keyOf(ref), {
      bytes,
      sizeBytes: object.sizeBytes ?? bytes?.length ?? 0,
      contentType: object.contentType,
      checksum: object.checksum ?? (bytes === null ? null : fnv1a(bytes)),
    });
  }

  finalizeUpload(ref: ObjectRef): AsyncResult<StoredObjectInfo> {
    const object = this.objects.get(keyOf(ref));
    if (object === undefined) return Promise.resolve(err(FileErrors.ObjectMissing({ ...ref })));
    return Promise.resolve(
      ok({
        sizeBytes: object.sizeBytes,
        contentType: object.contentType,
        checksum: object.checksum,
      }),
    );
  }

  getSignedUrl(
    ref: ObjectRef,
    expiresInSeconds: number,
    transform?: ImageTransform,
  ): AsyncResult<SignedUrl> {
    if (!this.objects.has(keyOf(ref)))
      return Promise.resolve(err(FileErrors.ObjectMissing({ ...ref })));
    const token = `sig-${++this.sequence}`;
    const expiresAt = new Date(this.clock.now().getTime() + expiresInSeconds * 1000);
    this.signatures.set(token, { ref, expiresAt });
    const route = transform === undefined ? 'object' : 'render/image';
    const query = transformToQuery(transform);
    const url =
      `${this.baseUrl}${STORAGE_API_PREFIX}/${route}/sign/${ref.bucket}/${ref.path}` +
      `?token=${token}&expires=${Math.floor(expiresAt.getTime() / 1000)}` +
      (query.length === 0 ? '' : `&${query}`);
    return Promise.resolve(ok({ url, expiresAt }));
  }

  /** Simulates a GET on a signed URL: which object it points at, or why the link no longer works. */
  resolveSignedUrl(url: string): Result<ObjectRef> {
    const token = tokenFrom(url);
    const signature = token === null ? undefined : this.signatures.get(token);
    if (signature === undefined) return err(CommonErrors.NotFound({ token }));
    if (this.clock.now().getTime() > signature.expiresAt.getTime()) {
      return err(FileErrors.SignedUrlExpired({ expiresAt: signature.expiresAt.toISOString() }));
    }
    if (!this.objects.has(keyOf(signature.ref)))
      return err(FileErrors.ObjectMissing({ ...signature.ref }));
    return ok(signature.ref);
  }

  getPublicUrl(ref: ObjectRef, transform?: ImageTransform): string {
    return this.urls.publicUrl(ref, transform);
  }

  delete(ref: ObjectRef): AsyncResult<void> {
    this.objects.delete(keyOf(ref));
    return Promise.resolve(ok());
  }

  copy(from: ObjectRef, to: ObjectRef): AsyncResult<void> {
    const object = this.objects.get(keyOf(from));
    if (object === undefined) return Promise.resolve(err(FileErrors.ObjectMissing({ ...from })));
    if (!isValidStoragePath(to.path))
      return Promise.resolve(err(FileErrors.InvalidPath({ path: to.path })));
    this.objects.set(keyOf(to), object);
    return Promise.resolve(ok());
  }

  has(ref: ObjectRef): boolean {
    return this.objects.has(keyOf(ref));
  }

  get(ref: ObjectRef): InMemoryObject | undefined {
    return this.objects.get(keyOf(ref));
  }

  get objectCount(): number {
    return this.objects.size;
  }
}
