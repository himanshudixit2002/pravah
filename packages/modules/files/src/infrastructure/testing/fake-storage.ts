import {
  type StorageBucketLike,
  type StorageErrorLike,
  type StorageResultLike,
  type StorageTransformLike,
} from '../supabase-client';

/** An object held by the fake: what `info()` reports about it. */
export interface FakeObject {
  readonly size: number;
  readonly contentType: string;
  readonly etag: string;
}

/**
 * Supabase Storage evaluates the caller's `storage.objects` insert policy when it signs an upload URL
 * (it test-inserts the object row with the caller's JWT). A guard stands in for that policy: return an
 * error to refuse the signature, as storage does for a user-scoped client the policy rejects.
 */
export type SignUploadGuard = (bucket: string, path: string) => StorageErrorLike | null;

interface TransformOptions {
  readonly transform?: StorageTransformLike;
}

function transformQuery(options: TransformOptions | undefined): string {
  return Object.entries(options?.transform ?? {})
    .map(([k, v]) => `${k}=${String(v)}`)
    .join('&');
}

/** The subset of Supabase `StorageFileApi` the adapter calls, over the fake's in-memory map. */
export class FakeStorageBucket implements StorageBucketLike {
  constructor(
    private readonly bucket: string,
    private readonly store: FakeStorage,
  ) {}

  createSignedUploadUrl(
    path: string,
  ): Promise<StorageResultLike<{ signedUrl: string; token: string; path: string }>> {
    const refused = this.store.signUploadGuard?.(this.bucket, path) ?? null;
    if (refused !== null) return Promise.resolve({ data: null, error: refused });
    const token = `tok-${++this.store.sequence}`;
    return Promise.resolve({
      data: {
        signedUrl: `${this.store.url}/object/upload/sign/${this.bucket}/${path}?token=${token}`,
        token,
        path,
      },
      error: null,
    });
  }

  info(
    path: string,
  ): Promise<StorageResultLike<{ size: number; contentType: string; etag: string }>> {
    const object = this.store.objects.get(`${this.bucket}/${path}`);
    if (object === undefined) return Promise.resolve({ data: null, error: this.notFound() });
    return Promise.resolve({
      data: { size: object.size, contentType: object.contentType, etag: `"${object.etag}"` },
      error: null,
    });
  }

  createSignedUrl(
    path: string,
    expiresIn: number,
    options?: TransformOptions,
  ): Promise<StorageResultLike<{ signedUrl: string }>> {
    if (!this.store.objects.has(`${this.bucket}/${path}`)) {
      return Promise.resolve({ data: null, error: this.notFound() });
    }
    const route = options?.transform === undefined ? 'object' : 'render/image';
    const query = transformQuery(options);
    const signedUrl =
      `${this.store.url}/${route}/sign/${this.bucket}/${path}?token=sig-${++this.store.sequence}` +
      `&exp=${expiresIn}` +
      (query.length === 0 ? '' : `&${query}`);
    return Promise.resolve({ data: { signedUrl }, error: null });
  }

  getPublicUrl(path: string, options?: TransformOptions): { data: { publicUrl: string } } {
    const query = transformQuery(options);
    const route = query.length === 0 ? 'object' : 'render/image';
    const suffix = query.length === 0 ? '' : `?${query}`;
    return {
      data: { publicUrl: `${this.store.url}/${route}/public/${this.bucket}/${path}${suffix}` },
    };
  }

  remove(paths: string[]): Promise<{ data: string[]; error: null }> {
    for (const path of paths) this.store.objects.delete(`${this.bucket}/${path}`);
    return Promise.resolve({ data: paths, error: null });
  }

  copy(
    fromPath: string,
    toPath: string,
    options?: { destinationBucket?: string },
  ): Promise<StorageResultLike<{ path: string }>> {
    const object = this.store.objects.get(`${this.bucket}/${fromPath}`);
    if (object === undefined) return Promise.resolve({ data: null, error: this.notFound() });
    this.store.objects.set(`${options?.destinationBucket ?? this.bucket}/${toPath}`, object);
    return Promise.resolve({ data: { path: toPath }, error: null });
  }

  private notFound(): StorageErrorLike {
    return { message: 'Object not found', statusCode: '404' };
  }
}

/** Supabase Storage in memory: objects keyed by `bucket/path`, plus failure-injection hooks. */
export class FakeStorage {
  readonly objects = new Map<string, FakeObject>();
  sequence = 0;
  /** Unset: the service role, which no storage policy constrains. */
  signUploadGuard: SignUploadGuard | undefined = undefined;
  /** Replaces individual calls of every bucket (sparse or failing responses); unset calls stay real. */
  overrides: Partial<StorageBucketLike> | undefined = undefined;

  constructor(readonly url = 'https://fake.supabase.co/storage/v1') {}

  from(bucket: string): StorageBucketLike {
    const base = new FakeStorageBucket(bucket, this);
    const o = this.overrides;
    if (o === undefined) return base;
    return {
      createSignedUploadUrl:
        o.createSignedUploadUrl ?? ((path) => base.createSignedUploadUrl(path)),
      info: o.info ?? ((path) => base.info(path)),
      createSignedUrl:
        o.createSignedUrl ??
        ((path, expiresIn, options) => base.createSignedUrl(path, expiresIn, options)),
      getPublicUrl: o.getPublicUrl ?? ((path, options) => base.getPublicUrl(path, options)),
      remove: o.remove ?? ((paths) => base.remove(paths)),
      copy: o.copy ?? ((fromPath, toPath, options) => base.copy(fromPath, toPath, options)),
    };
  }

  /** Simulates a completed client upload. */
  put(bucket: string, path: string, object: Partial<FakeObject> = {}): void {
    this.objects.set(`${bucket}/${path}`, {
      size: object.size ?? 0,
      contentType: object.contentType ?? 'application/octet-stream',
      etag: object.etag ?? `etag-${++this.sequence}`,
    });
  }
}
