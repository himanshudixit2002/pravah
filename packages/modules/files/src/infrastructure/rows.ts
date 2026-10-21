import { asId, CommonErrors, err, ok, type Result } from '@pravah/kernel';
import { z } from 'zod';
import { StoredFile, type StoredFileProps } from '../domain/file';
import { FILE_PURPOSES, FILE_STATUSES, FILE_VISIBILITIES, STORAGE_BUCKETS } from '../domain/types';

/** A `public.files` row as PostgREST returns it. Validated before anything touches it. */
export const FileRowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid().nullable(),
  owner_user_id: z.uuid().nullable(),
  bucket: z.enum(STORAGE_BUCKETS),
  path: z.string().min(1),
  content_type: z.string().min(1),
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
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
  created_by: z.uuid().nullable(),
  deleted_at: z.string().nullable(),
});
export type FileRow = z.infer<typeof FileRowSchema>;

/** Columns the application writes; audit columns and `version` are set by the database. */
export interface FileInsertRow {
  readonly id: string;
  readonly organization_id: string | null;
  readonly owner_user_id: string | null;
  readonly bucket: string;
  readonly path: string;
  readonly content_type: string;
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
}

/** Columns a `save` may change (attach, soft delete). */
export interface FileUpdateRow {
  readonly status: string;
  readonly owner_type: string;
  readonly owner_id: string;
  readonly deleted_at: string | null;
}

export function rowToFile(row: FileRow): StoredFile {
  const props: StoredFileProps = {
    id: asId(row.id),
    organizationId: row.organization_id === null ? null : asId(row.organization_id),
    ownerUserId: row.owner_user_id === null ? null : asId(row.owner_user_id),
    bucket: row.bucket,
    path: row.path,
    contentType: row.content_type,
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
    deletedAt: row.deleted_at === null ? null : new Date(row.deleted_at),
  };
  return StoredFile.rehydrate(props);
}

export function fileToInsertRow(file: StoredFile): FileInsertRow {
  const s = file.snapshot();
  return {
    id: s.id,
    organization_id: s.organizationId,
    owner_user_id: s.ownerUserId,
    bucket: s.bucket,
    path: s.path,
    content_type: s.contentType,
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
  };
}

export function fileToUpdateRow(file: StoredFile): FileUpdateRow {
  const s = file.snapshot();
  return {
    status: s.status,
    owner_type: s.ownerType,
    owner_id: s.ownerId,
    deleted_at: s.deletedAt === null ? null : s.deletedAt.toISOString(),
  };
}

/** Parses one untrusted row; a malformed row is a programmer or schema error, reported as Unexpected. */
export function parseFileRow(raw: unknown): Result<StoredFile> {
  const parsed = FileRowSchema.safeParse(raw);
  if (!parsed.success) {
    return err(
      CommonErrors.Unexpected({
        reason: 'files row failed validation',
        issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      }),
    );
  }
  return ok(rowToFile(parsed.data));
}

export function parseFileRows(raw: unknown): Result<StoredFile[]> {
  if (!Array.isArray(raw)) {
    return err(CommonErrors.Unexpected({ reason: 'expected an array of files rows' }));
  }
  const files: StoredFile[] = [];
  for (const item of raw as unknown[]) {
    const parsed = parseFileRow(item);
    if (!parsed.ok) return parsed;
    files.push(parsed.value);
  }
  return ok(files);
}
