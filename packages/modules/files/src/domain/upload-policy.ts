import { CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { FileErrors } from './errors';
import {
  type FileKind,
  type FileOwnership,
  type FilePurpose,
  type FileVisibility,
  type StorageBucket,
} from './types';

/** 1024^2 bytes. */
export const MEGABYTE = 1024 * 1024;

/** Allowed content types and size cap of one kind. */
export interface KindRule {
  readonly contentTypes: readonly string[];
  readonly maxBytes: number;
}

/** The validation matrix from the spec: image <= 10 MB, pdf <= 25 MB, csv/xlsx <= 50 MB. */
export const KIND_RULES: Readonly<Record<FileKind, KindRule>> = {
  image: {
    contentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
    maxBytes: 10 * MEGABYTE,
  },
  document: { contentTypes: ['application/pdf'], maxBytes: 25 * MEGABYTE },
  spreadsheet: {
    contentTypes: ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    maxBytes: 50 * MEGABYTE,
  },
};

/** Kinds a purpose accepts, its visibility (hence its bucket) and who owns its files. */
export interface PurposeRule {
  readonly kinds: readonly FileKind[];
  readonly visibility: FileVisibility;
  readonly ownership: FileOwnership;
}

/** What each purpose accepts, where it lives and who owns it. */
export const PURPOSE_RULES: Readonly<Record<FilePurpose, PurposeRule>> = {
  logo: { kinds: ['image'], visibility: 'public', ownership: 'organization' },
  product_image: { kinds: ['image'], visibility: 'public', ownership: 'organization' },
  avatar: { kinds: ['image'], visibility: 'public', ownership: 'user' },
  prize_image: { kinds: ['image'], visibility: 'public', ownership: 'organization' },
  invoice_pdf: { kinds: ['document'], visibility: 'private', ownership: 'organization' },
  claim_upload: { kinds: ['image', 'document'], visibility: 'private', ownership: 'user' },
  verification_doc: {
    kinds: ['image', 'document'],
    visibility: 'private',
    ownership: 'organization',
  },
  receipt: { kinds: ['image', 'document'], visibility: 'private', ownership: 'organization' },
  import: { kinds: ['spreadsheet'], visibility: 'private', ownership: 'organization' },
  export: {
    kinds: ['document', 'spreadsheet'],
    visibility: 'private',
    ownership: 'organization',
  },
  other: {
    kinds: ['image', 'document', 'spreadsheet'],
    visibility: 'private',
    ownership: 'organization',
  },
};

/** File extension used in storage paths, per allowed content type. */
export const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
} as const satisfies Readonly<Record<string, string>>;
/** A content type some kind allows (a key of `EXTENSIONS`). */
export type AllowedContentType = keyof typeof EXTENSIONS;

/** Whether a normalised content type is in the allow-list of any kind (see `normalizeContentType`). */
export function isAllowedContentType(value: string): value is AllowedContentType {
  return Object.prototype.hasOwnProperty.call(EXTENSIONS, value);
}

/** `public-media` for public files, `private-docs` for private ones (`files_bucket_matches_visibility`). */
export function bucketFor(visibility: FileVisibility): StorageBucket {
  return visibility === 'public' ? 'public-media' : 'private-docs';
}

/** Lower-cases and drops parameters such as `; charset=utf-8` so the allow-list compares plainly. */
export function normalizeContentType(raw: string): string {
  return (raw.split(';')[0] ?? '').trim().toLowerCase();
}

/** The kind (image, document, spreadsheet) of a content type, or `null` when no kind allows it. */
export function kindOf(contentType: string): FileKind | null {
  const normalized = normalizeContentType(contentType);
  for (const kind of Object.keys(KIND_RULES) as FileKind[]) {
    if (KIND_RULES[kind].contentTypes.includes(normalized)) return kind;
  }
  return null;
}

/** The largest size the matrix allows for a content type, or null when the type is not allowed at all. */
export function maxBytesFor(contentType: string): number | null {
  const kind = kindOf(contentType);
  return kind === null ? null : KIND_RULES[kind].maxBytes;
}

/** Every content type a purpose accepts, for error details and file pickers (`accept=`). */
export function allowedContentTypesFor(purpose: FilePurpose): readonly string[] {
  return PURPOSE_RULES[purpose].kinds.flatMap((kind) => KIND_RULES[kind].contentTypes);
}

/** Everything a validated upload intent needs to know before a row or a signed URL exists. */
export interface UploadSpec {
  readonly purpose: FilePurpose;
  readonly kind: FileKind;
  readonly contentType: string;
  readonly extension: string;
  readonly maxBytes: number;
  readonly visibility: FileVisibility;
  readonly bucket: StorageBucket;
  readonly ownership: FileOwnership;
}

/** What `validateUpload` checks: the purpose, the declared content type and size. */
export interface ValidateUploadInput {
  readonly purpose: FilePurpose;
  readonly contentType: string;
  readonly sizeBytes: number;
}

/** Applies the type allow-list and size cap for a purpose. */
export function validateUpload(input: ValidateUploadInput): Result<UploadSpec> {
  const contentType = normalizeContentType(input.contentType);
  const rule = PURPOSE_RULES[input.purpose];
  const kind = kindOf(contentType);
  if (kind === null || !isAllowedContentType(contentType) || !rule.kinds.includes(kind)) {
    return err(
      FileErrors.UnsupportedContentType({
        purpose: input.purpose,
        contentType,
        allowed: allowedContentTypesFor(input.purpose),
      }),
    );
  }
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) {
    return err(CommonErrors.ValidationFailed({ field: 'sizeBytes', value: input.sizeBytes }));
  }
  const maxBytes = KIND_RULES[kind].maxBytes;
  if (input.sizeBytes > maxBytes) {
    return err(FileErrors.TooLarge({ sizeBytes: input.sizeBytes, maxBytes, kind }));
  }
  return ok({
    purpose: input.purpose,
    kind,
    contentType,
    extension: EXTENSIONS[contentType],
    maxBytes,
    visibility: rule.visibility,
    bucket: bucketFor(rule.visibility),
    ownership: rule.ownership,
  });
}
