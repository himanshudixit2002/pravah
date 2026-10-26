import { type Id } from '@pravah/kernel';

/** Identifier of a `files` row; the storage object path embeds it so the two never drift apart. */
export type FileId = Id<'FileId'>;

/** Supabase Storage buckets this module owns. Public bytes are served without a signature. */
export const STORAGE_BUCKETS = ['public-media', 'private-docs'] as const;
/** `public-media` or `private-docs`. */
export type StorageBucket = (typeof STORAGE_BUCKETS)[number];

/** Public files are served to anyone from `public-media`; private ones only through signed URLs. */
export const FILE_VISIBILITIES = ['public', 'private'] as const;
/** `public` or `private`. */
export type FileVisibility = (typeof FILE_VISIBILITIES)[number];

/** Why a file exists. The purpose decides the allowed types, the size cap, the bucket and who owns it. */
export const FILE_PURPOSES = [
  'logo',
  'product_image',
  'avatar',
  'invoice_pdf',
  'claim_upload',
  'verification_doc',
  'receipt',
  'prize_image',
  'import',
  'export',
  'other',
] as const;
/** One of `FILE_PURPOSES`. */
export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** Lifecycle: `pending` (upload intent) -> `ready` -> `deleted` (soft, until the purge). */
export const FILE_STATUSES = ['pending', 'ready', 'deleted'] as const;
/** One of `FILE_STATUSES`. */
export type FileStatus = (typeof FILE_STATUSES)[number];

/** Broad content categories; each has its own allow-list and size cap. */
export const FILE_KINDS = ['image', 'document', 'spreadsheet'] as const;
/** `image`, `document` or `spreadsheet`. */
export type FileKind = (typeof FILE_KINDS)[number];

/** Organization-owned files count towards the tenant quota; user-owned files (avatars, claim uploads) do not. */
export const FILE_OWNERSHIPS = ['organization', 'user'] as const;
/** `organization` or `user`. */
export type FileOwnership = (typeof FILE_OWNERSHIPS)[number];

/** Default owner types. Other modules attach files to their own entities ("product", "invoice", ...). */
export const OWNER_TYPE_ORGANIZATION = 'organization';
/** Default owner type of user files (avatars, claim uploads). */
export const OWNER_TYPE_USER = 'user';

/** `product`, `invoice_line`, ... : lower snake case, 2 to 40 characters. */
export const OWNER_TYPE_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
/** Longest `ownerId` accepted (the `owner_id` check). */
export const OWNER_ID_MAX_LENGTH = 128;

/** A storage object, independent of the row that describes it. */
export interface ObjectRef {
  readonly bucket: StorageBucket;
  readonly path: string;
}
