import { defineError } from '@pravah/kernel';

/** Expected failures of the files module. Codes are stable; the UI translates them. */
export const FileErrors = {
  NotFound: defineError('FILE_NOT_FOUND', 'File not found'),
  UnsupportedContentType: defineError(
    'FILE_UNSUPPORTED_CONTENT_TYPE',
    'This file type is not allowed for this purpose',
  ),
  TooLarge: defineError('FILE_TOO_LARGE', 'This file is larger than the allowed size'),
  NotReady: defineError('FILE_NOT_READY', 'This file has not finished uploading'),
  ObjectMissing: defineError('FILE_OBJECT_MISSING', 'The uploaded bytes were not found in storage'),
  ContentTypeMismatch: defineError(
    'FILE_CONTENT_TYPE_MISMATCH',
    'The uploaded file does not match the declared type',
  ),
  QuotaExceeded: defineError('FILE_QUOTA_EXCEEDED', 'Your storage quota is full'),
  SignedUrlExpired: defineError('FILE_SIGNED_URL_EXPIRED', 'This link has expired'),
  InvalidPath: defineError('FILE_INVALID_PATH', 'Invalid storage path'),
  InvalidTransform: defineError('FILE_INVALID_TRANSFORM', 'Invalid image transform'),
  InvalidOwner: defineError('FILE_INVALID_OWNER', 'Invalid owner reference'),
  StorageFailure: defineError(
    'FILE_STORAGE_FAILURE',
    'The storage service failed; please try again',
  ),
} as const;
