/**
 * @pravah/files public API. Other modules import only from this file.
 * FileStorage port, signed URLs, upload validation, Supabase Storage adapter.
 */
export const MODULE_NAME = 'files' as const;

// Domain
export { FileErrors } from './domain/errors';
export {
  StoredFile,
  validateOwnerRef,
  type CreateFileInput,
  type FinalizeInput,
  type FinalizeMeta,
  type OwnerRef,
  type StoredFileProps,
} from './domain/file';
export {
  IMAGE_TRANSFORM_LIMITS,
  RESIZE_MODES,
  normalizeImageTransform,
  transformToQuery,
  type ImageTransform,
  type ResizeMode,
} from './domain/image-transform';
export {
  ImageUrlBuilder,
  STORAGE_API_PREFIX,
  type ImageUrlBuilderOptions,
  type LoaderArgs,
} from './domain/image-url';
export {
  type FileRepository,
  type FileStorage,
  type MetadataStripper,
  type OwnerFilesQuery,
  type PublicFileRef,
  type SignedUrl,
  type StorageQuotaPolicy,
  type StoredObjectInfo,
  type UploadTarget,
} from './domain/ports';
export {
  DEFAULT_STORAGE_QUOTA_BYTES,
  GIGABYTE,
  checkQuota,
  createStorageQuotaPolicy,
  type QuotaCheckInput,
  type StorageQuotaHook,
  type StorageQuotaPolicyOptions,
} from './domain/quota';
export { canTransition, transition, type FileTransitionEvent } from './domain/state-machine';
export {
  STORAGE_PATH_MAX_LENGTH,
  USER_PATH_PREFIX,
  buildStoragePath,
  isValidStoragePath,
  type StoragePathInput,
} from './domain/storage-path';
export {
  FILE_KINDS,
  FILE_OWNERSHIPS,
  FILE_PURPOSES,
  FILE_STATUSES,
  FILE_VISIBILITIES,
  OWNER_ID_MAX_LENGTH,
  OWNER_TYPE_ORGANIZATION,
  OWNER_TYPE_PATTERN,
  OWNER_TYPE_USER,
  STORAGE_BUCKETS,
  type FileId,
  type FileKind,
  type FileOwnership,
  type FilePurpose,
  type FileStatus,
  type FileVisibility,
  type ObjectRef,
  type StorageBucket,
} from './domain/types';
export {
  EXTENSIONS,
  KIND_RULES,
  MEGABYTE,
  PURPOSE_RULES,
  allowedContentTypesFor,
  bucketFor,
  isAllowedContentType,
  kindOf,
  maxBytesFor,
  normalizeContentType,
  validateUpload,
  type AllowedContentType,
  type KindRule,
  type PurposeRule,
  type UploadSpec,
  type ValidateUploadInput,
} from './domain/upload-policy';

// Application
export {
  isServiceContext,
  requireReadAccess,
  requireServiceRole,
  requireWriteAccess,
} from './application/access';
export { AttachFileUseCase } from './application/attach-file';
export { DeleteFileUseCase } from './application/delete-file';
export {
  DEFAULT_FILES_CONFIG,
  PERMISSION_FILE_UPLOAD,
  type FilesConfig,
  type FilesDeps,
} from './application/deps';
export { toFileDto } from './application/dto';
export { FinalizeUploadUseCase } from './application/finalize-upload';
export { GetFileUrlUseCase } from './application/get-file-url';
export { ListFilesForOwnerUseCase } from './application/list-files-for-owner';
export { DEFAULT_PURGE_BATCH, PurgeDeletedFilesUseCase } from './application/purge-deleted-files';
export { GetFileQuery } from './application/queries/get-file';
export { GetStorageUsageQuery } from './application/queries/get-storage-usage';
export { RequestUploadUseCase } from './application/request-upload';

// Contracts
export * from './contracts';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are deliberately not
// exported: importing this entry point must never load Vitest at runtime (wave-1 rule).
export {
  createFilesModule,
  createInMemoryFiles,
  createSupabaseFiles,
  type FilesModule,
  type FilesModuleDeps,
  type InMemoryFiles,
  type InMemoryFilesOptions,
  type SupabaseFilesOptions,
} from './infrastructure/factories';
export { InMemoryFileRepository } from './infrastructure/in-memory-file-repository';
export {
  IN_MEMORY_BASE_URL,
  IN_MEMORY_UPLOAD_URL_TTL_SECONDS,
  InMemoryFileStorage,
  fnv1a,
  type InMemoryFileStorageOptions,
  type InMemoryObject,
  type UploadBody,
} from './infrastructure/in-memory-file-storage';
export { NoopMetadataStripper } from './infrastructure/noop-metadata-stripper';
export {
  FileRowSchema,
  PublicFileRefRowSchema,
  fileToInsertRow,
  fileToUpdateRow,
  parseFileRow,
  parseFileRows,
  parsePublicFileRef,
  parseRawFileRows,
  rowToFile,
  type FileInsertRow,
  type FileRow,
  type FileUpdateRow,
} from './infrastructure/rows';
export {
  asDbClientLike,
  asStorageClientLike,
  type FilesDbClient,
  type FilesDbClientLike,
  type FilesFilterLike,
  type FilesStorageClient,
  type FilesStorageClientLike,
  type FilesTableLike,
  type StorageBucketLike,
  type StorageErrorLike,
  type StorageResultLike,
  type StorageTransformLike,
} from './infrastructure/supabase-client';
export {
  mapStorageError,
  mapSupabaseError,
  type PostgrestResult,
  type SupabaseErrorLike,
} from './infrastructure/supabase-errors';
export {
  FILES_TABLE,
  RPC_FILES_FINALIZE,
  RPC_FILES_PUBLIC_REF,
  RPC_FILES_QUOTA_USED,
  SupabaseFileRepository,
} from './infrastructure/supabase-file-repository';
export {
  SUPABASE_UPLOAD_URL_TTL_SECONDS,
  SupabaseFileStorage,
} from './infrastructure/supabase-file-storage';
