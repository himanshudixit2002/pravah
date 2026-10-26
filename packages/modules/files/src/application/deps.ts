import { type IdGenerator } from '@pravah/kernel';
import { type FileRepository, type FileStorage, type StorageQuotaPolicy } from '../domain/ports';

/** Tunables of the module; `DEFAULT_FILES_CONFIG` holds the defaults. */
export interface FilesConfig {
  /** Signed download URL lifetime when the caller does not ask for one. */
  readonly defaultSignedUrlTtlSeconds: number;
  /** Hard cap on signed download URL lifetime, whatever the caller asks for. */
  readonly maxSignedUrlTtlSeconds: number;
  /** How long a soft-deleted file keeps its bytes before the purge job removes them. */
  readonly purgeGraceSeconds: number;
  /**
   * How long an upload intent may stay `pending` before the purge job treats it as abandoned and removes
   * its row and any bytes that landed. Longer than any signed upload URL (2 hours) by a wide margin.
   */
  readonly pendingIntentTtlSeconds: number;
}

/**
 * Signed URLs last 15 minutes by default and 7 days at most; deleted bytes stay 7 days; intents are
 * abandoned after 24 hours.
 */
export const DEFAULT_FILES_CONFIG: FilesConfig = {
  defaultSignedUrlTtlSeconds: 15 * 60,
  maxSignedUrlTtlSeconds: 7 * 24 * 60 * 60,
  purgeGraceSeconds: 7 * 24 * 60 * 60,
  pendingIntentTtlSeconds: 24 * 60 * 60,
};

/** Everything the use cases need; built once by `createFilesModule`. */
export interface FilesDeps {
  readonly storage: FileStorage;
  readonly repository: FileRepository;
  readonly ids: IdGenerator;
  readonly quota: StorageQuotaPolicy;
  readonly config: FilesConfig;
}

/** The permission that gates every organization-side write in this module (upload, attach, delete). */
export const PERMISSION_FILE_UPLOAD = 'file.upload';
