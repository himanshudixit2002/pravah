/**
 * The slice of supabase-js the files adapters touch, written as structural types so the adapters can be
 * tested with plain objects and never instantiate supabase-js's query-builder generics (TS2589). Same
 * pattern as identity-access: the factories accept anything shaped like a client, narrow it once with
 * `asDbClientLike` / `asStorageClientLike`, and `supabase-composition.test.ts` proves at runtime that a
 * real `createClient(...)` exposes every member used here.
 */
import { type PostgrestResult } from './supabase-errors';

/** A PostgREST filter chain as the repository uses it; awaiting it runs the query. */
export interface FilesFilterLike extends PromiseLike<PostgrestResult> {
  select(columns?: string): FilesFilterLike;
  eq(column: string, value: unknown): FilesFilterLike;
  neq(column: string, value: unknown): FilesFilterLike;
  lte(column: string, value: unknown): FilesFilterLike;
  in(column: string, values: readonly unknown[]): FilesFilterLike;
  or(filters: string): FilesFilterLike;
  order(column: string, options?: { ascending?: boolean }): FilesFilterLike;
  limit(count: number): FilesFilterLike;
  maybeSingle(): PromiseLike<PostgrestResult>;
}

/** `client.from('files')`. */
export interface FilesTableLike {
  select(columns?: string): FilesFilterLike;
  insert(values: object): FilesFilterLike;
  update(values: object): FilesFilterLike;
  delete(): FilesFilterLike;
}

/** What `SupabaseFileRepository` calls: the `files` table and the files RPCs. */
export interface FilesDbClientLike {
  from(table: string): FilesTableLike;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResult>;
}

/** The error object supabase-js storage calls resolve with. */
export interface StorageErrorLike {
  readonly message: string;
  readonly status?: number | undefined;
  readonly statusCode?: string | undefined;
}

/**
 * Storage calls resolve to data or an error; the adapter also copes with a response carrying
 * neither.
 */
export interface StorageResultLike<T> {
  readonly data: T | null;
  readonly error: StorageErrorLike | null;
}

/** Image transformation options as storage-js takes them (the same names as the URL parameters). */
export interface StorageTransformLike {
  width?: number;
  height?: number;
  resize?: 'cover' | 'contain' | 'fill';
  quality?: number;
  format?: 'origin';
}

/** `client.storage.from(bucket)`: the calls `SupabaseFileStorage` makes. */
export interface StorageBucketLike {
  createSignedUploadUrl(
    path: string,
  ): PromiseLike<
    StorageResultLike<{ readonly signedUrl: string; readonly token: string; readonly path: string }>
  >;
  info(path: string): PromiseLike<
    StorageResultLike<{
      readonly size?: number | undefined;
      readonly contentType?: string | undefined;
      readonly etag?: string | undefined;
    }>
  >;
  createSignedUrl(
    path: string,
    expiresIn: number,
    options?: { transform?: StorageTransformLike },
  ): PromiseLike<StorageResultLike<{ readonly signedUrl: string }>>;
  getPublicUrl(
    path: string,
    options?: { transform?: StorageTransformLike },
  ): { readonly data: { readonly publicUrl: string } };
  remove(paths: string[]): PromiseLike<{ readonly error: StorageErrorLike | null }>;
  copy(
    fromPath: string,
    toPath: string,
    options?: { destinationBucket?: string },
  ): PromiseLike<{ readonly error: StorageErrorLike | null }>;
}

/** What `SupabaseFileStorage` calls: Supabase Storage. */
export interface FilesStorageClientLike {
  readonly storage: { from(bucket: string): StorageBucketLike };
}

/**
 * What `createSupabaseFiles` and `SupabaseFileRepository` accept as the rows client: a real
 * `SupabaseClient` (the caller's session, or the service role in workers) or a `FilesDbClientLike`. The
 * parameter types are `never` on purpose: a real client is assignable without TypeScript comparing its
 * query-builder generics, which are too deep to compare structurally.
 */
export interface FilesDbClient {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/**
 * What `createSupabaseFiles` and `SupabaseFileStorage` accept as the storage client: a real
 * `SupabaseClient` built with the service-role key, or a `FilesStorageClientLike`.
 */
export interface FilesStorageClient {
  readonly storage: { from(bucket: never): unknown };
}

/** Narrows by assertion; the runtime test with a real client backs it. */
export function asDbClientLike(client: FilesDbClient): FilesDbClientLike {
  return client as FilesDbClientLike;
}

/** Narrows by assertion; the runtime test with a real client backs it. */
export function asStorageClientLike(client: FilesStorageClient): FilesStorageClientLike {
  return client as FilesStorageClientLike;
}
