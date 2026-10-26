import { type EventPublisher } from '@pravah/events';
import { SequentialIdGenerator, systemClock, type Clock, type IdGenerator } from '@pravah/kernel';
import { InMemoryFileRepository } from './in-memory-file-repository';
import { InMemoryFileStorage, type InMemoryFileStorageOptions } from './in-memory-file-storage';
import { NoopMetadataStripper } from './noop-metadata-stripper';
import { type FilesDbClient, type FilesStorageClient } from './supabase-client';
import { SupabaseFileRepository } from './supabase-file-repository';
import { SupabaseFileStorage } from './supabase-file-storage';
import { AttachFileUseCase } from '../application/attach-file';
import { DeleteFileUseCase } from '../application/delete-file';
import { DEFAULT_FILES_CONFIG, type FilesConfig, type FilesDeps } from '../application/deps';
import { FinalizeUploadUseCase } from '../application/finalize-upload';
import { GetFileUrlUseCase } from '../application/get-file-url';
import { ListFilesForOwnerUseCase } from '../application/list-files-for-owner';
import { PurgeDeletedFilesUseCase } from '../application/purge-deleted-files';
import { GetFileQuery } from '../application/queries/get-file';
import { GetStorageUsageQuery } from '../application/queries/get-storage-usage';
import { RequestUploadUseCase } from '../application/request-upload';
import {
  type FileRepository,
  type FileStorage,
  type MetadataStripper,
  type StorageQuotaPolicy,
} from '../domain/ports';
import { createStorageQuotaPolicy } from '../domain/quota';

/** The wired module: every use case and query, plus the ports the composition root may reuse. */
export interface FilesModule {
  readonly requestUpload: RequestUploadUseCase;
  readonly finalizeUpload: FinalizeUploadUseCase;
  readonly getFileUrl: GetFileUrlUseCase;
  readonly deleteFile: DeleteFileUseCase;
  readonly attachFile: AttachFileUseCase;
  readonly listFilesForOwner: ListFilesForOwnerUseCase;
  readonly purgeDeletedFiles: PurgeDeletedFilesUseCase;
  readonly getFile: GetFileQuery;
  readonly getStorageUsage: GetStorageUsageQuery;
  readonly metadataStripper: MetadataStripper;
  readonly deps: FilesDeps;
}

/**
 * Inputs of `createFilesModule`: the two ports and an id generator; everything else has defaults.
 */
export interface FilesModuleDeps {
  readonly storage: FileStorage;
  readonly repository: FileRepository;
  readonly ids: IdGenerator;
  readonly quota?: StorageQuotaPolicy | undefined;
  readonly metadataStripper?: MetadataStripper | undefined;
  readonly config?: Partial<FilesConfig> | undefined;
}

/** Composition helper: adapters in, use cases out. Apps call this from their container. */
export function createFilesModule(input: FilesModuleDeps): FilesModule {
  const deps: FilesDeps = {
    storage: input.storage,
    repository: input.repository,
    ids: input.ids,
    quota: input.quota ?? createStorageQuotaPolicy(),
    config: { ...DEFAULT_FILES_CONFIG, ...input.config },
  };
  return {
    requestUpload: new RequestUploadUseCase(deps),
    finalizeUpload: new FinalizeUploadUseCase(deps),
    getFileUrl: new GetFileUrlUseCase(deps),
    deleteFile: new DeleteFileUseCase(deps),
    attachFile: new AttachFileUseCase(deps),
    listFilesForOwner: new ListFilesForOwnerUseCase(deps),
    purgeDeletedFiles: new PurgeDeletedFilesUseCase(deps),
    getFile: new GetFileQuery(deps),
    getStorageUsage: new GetStorageUsageQuery(deps),
    metadataStripper: input.metadataStripper ?? new NoopMetadataStripper(),
    deps,
  };
}

/** Options of `createInMemoryFiles`. */
export interface InMemoryFilesOptions {
  readonly clock?: Clock | undefined;
  readonly ids?: IdGenerator | undefined;
  /** Receives `FileUploaded` when an upload is finalized (tests pass the harness bus). */
  readonly publisher?: EventPublisher | undefined;
  readonly quota?: StorageQuotaPolicy | undefined;
  readonly config?: Partial<FilesConfig> | undefined;
  readonly storageOptions?: InMemoryFileStorageOptions | undefined;
}

/** The in-memory module plus its adapters and clock, so tests can drive storage directly. */
export interface InMemoryFiles extends FilesModule {
  readonly storage: InMemoryFileStorage;
  readonly repository: InMemoryFileRepository;
  readonly clock: Clock;
}

/** Everything in memory: tests, demos and other modules' tests that need a file to exist. */
export function createInMemoryFiles(options: InMemoryFilesOptions = {}): InMemoryFiles {
  const clock = options.clock ?? systemClock;
  const storage = new InMemoryFileStorage(clock, options.storageOptions);
  const repository = new InMemoryFileRepository(options.publisher);
  const module = createFilesModule({
    storage,
    repository,
    ids: options.ids ?? new SequentialIdGenerator(),
    quota: options.quota,
    config: options.config,
  });
  return { ...module, storage, repository, clock };
}

/** Options of `createSupabaseFiles`: which client each adapter receives (ADR-0121). */
export interface SupabaseFilesOptions {
  /**
   * Given to `SupabaseFileStorage`. A service-role client, server-only, shared by every request: it
   * signs upload and download URLs, reads object metadata and deletes bytes. It must be the service
   * role: `private-docs` has no read policy, so a user-scoped client can neither sign its download URLs
   * nor read its objects' metadata. It never touches `files` rows.
   */
  readonly storageClient: FilesStorageClient;
  /**
   * Given to `SupabaseFileRepository`, for `files` rows and the files RPCs. In request handlers this is
   * the caller's session client (user JWT, or the anon key for visitors), so Row Level Security and
   * `files_finalize` check every row the use cases touch after the use cases checked the permission.
   * Only workers (the purge job, which hard-deletes rows) pass the service-role client here.
   */
  readonly dbClient: FilesDbClient;
  readonly ids: IdGenerator;
  readonly clock?: Clock | undefined;
  readonly quota?: StorageQuotaPolicy | undefined;
  readonly metadataStripper?: MetadataStripper | undefined;
  readonly config?: Partial<FilesConfig> | undefined;
}

/**
 * Production wiring. Bytes and rows deliberately use different clients (ADR-0121): storage needs the
 * service role, rows need the caller's identity. Request handlers build the module per request with the
 * shared service-role `storageClient` and that request's `dbClient`; workers pass the service-role
 * client as both. Both accept a real `SupabaseClient`.
 */
export function createSupabaseFiles(options: SupabaseFilesOptions): FilesModule {
  const clock = options.clock ?? systemClock;
  return createFilesModule({
    storage: new SupabaseFileStorage(options.storageClient, clock),
    repository: new SupabaseFileRepository(options.dbClient),
    ids: options.ids,
    quota: options.quota,
    metadataStripper: options.metadataStripper,
    config: options.config,
  });
}
