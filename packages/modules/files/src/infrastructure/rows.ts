import { asId, CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { StoredFile, type StoredFileProps } from '../domain/file';
import { type PublicFileRef } from '../domain/ports';
import { FILE_PURPOSES, FILE_STATUSES, FILE_VISIBILITIES, STORAGE_BUCKETS } from '../domain/types';

/** PostgREST renders `timestamptz` as ISO 8601 with an offset and up to microsecond precision. */
const Timestamp = z.iso.datetime({ offset: true });

/** A `public.files` row as PostgREST returns it. Validated before anything touches it. */
export const FileRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid().nullable(),
  owner_user_id: z.uuid().nullable(),
  bucket: z.enum(STORAGE_BUCKETS),
  path: z.string().min(1),
  content_type: z.string().min(1),
  file_name: z.string().min(1).nullable(),
  size_bytes: z.coerce.number().int().nonnegative(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  visibility: z.enum(FILE_VISIBILITIES),
  purpose: z.enum(FILE_PURPOSES),
  status: z.enum(FILE_STATUSES),
  owner_type: z.string().min(1),
  owner_id: z.string().min(1),
  checksum: z.string().nullable(),
  version: z.number().int().positive(),
  created_at: Timestamp,
  updated_at: Timestamp,
  created_by: z.uuid().nullable(),
  updated_by: z.uuid().nullable(),
  deleted_at: Timestamp.nullable(),
});
/** A validated `public.files` row. */
export type FileRow = z.infer<typeof FileRowSchema>;

/** What `files_public_ref` returns for a public, ready file: public fields only. */
export const PublicFileRefRowSchema = z.object({
  id: z.uuid(),
  bucket: z.enum(STORAGE_BUCKETS),
  path: z.string().min(1),
  content_type: z.string().min(1),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

/** Columns the application writes; `version` and timestamps are set by the database. */
export interface FileInsertRow {
  readonly id: string;
  readonly organization_id: string | null;
  readonly owner_user_id: string | null;
  readonly bucket: string;
  readonly path: string;
  readonly content_type: string;
  readonly file_name: string | null;
  readonly size_bytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly visibility: string;
  readonly purpose: string;
  readonly status: string;
  readonly owner_type: string;
  readonly owner_id: string;
  readonly checksum: string | null;
  readonly created_by: string | null;
  readonly updated_by: string | null;
}

/**
 * Columns a `save` may change (attach, soft delete). `updated_by` is sent explicitly: the foundation
 * trigger only fills it when a write leaves it null, which an update never does.
 */
export interface FileUpdateRow {
  readonly status: string;
  readonly owner_type: string;
  readonly owner_id: string;
  readonly deleted_at: string | null;
  readonly updated_by: string | null;
}

/** Builds the aggregate from a validated row. */
export function rowToFile(row: FileRow): StoredFile {
  const props: StoredFileProps = {
    id: asId(row.id),
    organizationId: row.organization_id === null ? null : asId(row.organization_id),
    ownerUserId: row.owner_user_id === null ? null : asId(row.owner_user_id),
    bucket: row.bucket,
    path: row.path,
    contentType: row.content_type,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    width: row.width,
    height: row.height,
    visibility: row.visibility,
    purpose: row.purpose,
    status: row.status,
    ownerType: row.owner_type,
    ownerId: row.owner_id,
    checksum: row.checksum,
    version: row.version,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    createdBy: row.created_by === null ? null : asId(row.created_by),
    updatedBy: row.updated_by === null ? null : asId(row.updated_by),
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at),
  };
  return StoredFile.rehydrate(props);
}

/** The row an `insert` sends for a new (pending) file. */
export function fileToInsertRow(file: StoredFile): FileInsertRow {
  const s = file.snapshot();
  return {
    id: s.id,
    organization_id: s.organizationId,
    owner_user_id: s.ownerUserId,
    bucket: s.bucket,
    path: s.path,
    content_type: s.contentType,
    file_name: s.fileName,
    size_bytes: s.sizeBytes,
    width: s.width,
    height: s.height,
    visibility: s.visibility,
    purpose: s.purpose,
    status: s.status,
    owner_type: s.ownerType,
    owner_id: s.ownerId,
    checksum: s.checksum,
    created_by: s.createdBy,
    updated_by: s.updatedBy,
  };
}

/** The patch a `save` sends; identity, location and type never change after insert. */
export function fileToUpdateRow(file: StoredFile): FileUpdateRow {
  const s = file.snapshot();
  return {
    status: s.status,
    owner_type: s.ownerType,
    owner_id: s.ownerId,
    deleted_at: s.deletedAt === null ? null : s.deletedAt.toISOString(),
    updated_by: s.updatedBy,
  };
}

function invalid(reason: string, error: z.ZodError): Result<never> {
  return err(
    CommonErrors.Unexpected({
      reason,
      issues: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    }),
  );
}

/** Parses one untrusted row; a malformed row is a programmer or schema error, reported as Unexpected. */
export function parseFileRow(raw: unknown): Result<StoredFile> {
  const parsed = FileRowSchema.safeParse(raw);
  return parsed.success
    ? ok(rowToFile(parsed.data))
    : invalid('files row failed validation', parsed.error);
}

/** Validates a list of rows and keeps them as rows (keyset cursors need `created_at` as stored). */
export function parseRawFileRows(raw: unknown): Result<FileRow[]> {
  if (!Array.isArray(raw)) {
    return err(CommonErrors.Unexpected({ reason: 'expected an array of files rows' }));
  }
  const rows: FileRow[] = [];
  for (const item of raw as unknown[]) {
    const parsed = FileRowSchema.safeParse(item);
    if (!parsed.success) return invalid('files row failed validation', parsed.error);
    rows.push(parsed.data);
  }
  return ok(rows);
}

/** Validates a list of rows and builds the aggregates. */
export function parseFileRows(raw: unknown): Result<StoredFile[]> {
  const rows = parseRawFileRows(raw);
  return rows.ok ? ok(rows.value.map(rowToFile)) : rows;
}

/** Parses the `files_public_ref` result: `null` when the file is not public and ready. */
export function parsePublicFileRef(raw: unknown): Result<PublicFileRef | null> {
  if (raw === null || raw === undefined) return ok(null);
  const parsed = PublicFileRefRowSchema.safeParse(raw);
  if (!parsed.success)
    return invalid('files_public_ref returned an unexpected shape', parsed.error);
  const row = parsed.data;
  return ok({
    id: asId(row.id),
    ref: { bucket: row.bucket, path: row.path },
    contentType: row.content_type,
    width: row.width,
    height: row.height,
  });
}
