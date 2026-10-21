# files

Wave 1 · `@pravah/files` · migration `20261021010400_files.sql` · pgTAP `supabase/tests/files.sql` · ADR-0120

## Responsibilities

- Validated upload intents: content type allow-list and size cap per purpose, quota per organization.
- Object storage behind the `FileStorage` port: signed upload URLs, signed expiring download URLs for
  private files, permanent public URLs, image transforms, delete, copy.
- The `files` row that every other module references by id, with an owner (`ownerType`, `ownerId`) the
  consuming module sets when it attaches the file to its own entity.
- Lifecycle: `pending` → `ready` (`FileUploaded`) → `deleted` (soft) → purged by the worker.

Not responsible for: rendering images (apps use `ImageUrlBuilder`), stripping EXIF from originals
(`MetadataStripper` port, `TODO(later-exif-strip-edge)`), plan-aware quotas
(`StorageQuotaPolicy` hook, `TODO(later-storage-quota-entitlement)`), scheduling the purge
(`TODO(later-files-cleanup-job)`).

## Entities and invariants

`StoredFile` (`src/domain/file.ts`) is the only aggregate. Snapshot fields: `id`, `organizationId`,
`ownerUserId`, `bucket`, `path`, `contentType`, `sizeBytes`, `width`, `height`, `visibility`, `purpose`,
`status`, `ownerType`, `ownerId`, `checksum`, `version`, audit dates, `deletedAt`.

| Invariant | Where enforced |
| --- | --- |
| Content type is in the allow-list for the purpose; size ≤ cap (image 10 MB jpg/png/webp/avif, pdf 25 MB, csv/xlsx 50 MB) | `validateUpload`, `FinalizeUpload` re-check against storage, `app.files_max_bytes` check constraints |
| Visibility and bucket follow the purpose (`public-media` for logo/product_image/avatar/prize_image, `private-docs` otherwise) | `PURPOSE_RULES`, `files_bucket_matches_visibility` |
| Ownership follows the purpose: `avatar` and `claim_upload` are user-owned (`ownerUserId`), everything else organization-owned | `StoredFile.create`, `files_user_purposes`, `files_owner_present` |
| Every file has an owner; default `('organization', orgId)` or `('user', userId)`; `ownerType` is lower snake case | `validateOwnerRef`, `owner_type` check |
| Path is `<orgId>/<purpose>/<fileId>.<ext>` or `users/<userId>/<purpose>/<fileId>.<ext>`, unique, no traversal | `buildStoragePath`, `isValidStoragePath`, `path` unique + check |
| Only `pending → ready`, `pending|ready → deleted` | `transition()`, `files_finalize` |
| `deleted` ⇔ `deleted_at` set | `markDeleted`, `files_deleted_consistent` |
| Organization quota = Σ `size_bytes` of live organization-owned pending+ready rows ≤ plan limit (default 2 GB) | `RequestUpload` + `checkQuota`, `files_quota_used` |

## Ports (`src/domain/ports.ts`)

- `FileStorage`: `createUploadUrl(bucket, path, contentType, maxBytes)`, `finalizeUpload(ref)`,
  `getSignedUrl(ref, expiresInSeconds, transform?)`, `getPublicUrl(ref, transform?)`, `delete(ref)`,
  `copy(from, to)`. Adapters: `SupabaseFileStorage`, `InMemoryFileStorage` (token expiry against the
  injected `Clock`). Contract suite `fileStorageContract` runs against both.
- `FileRepository`: `insert`, `findById`, `finalize` (unit of work: status flip + event), `save`
  (optimistic concurrency on `version`), `listForOwner` (keyset), `quotaUsed`, `listDeletedBefore`,
  `remove`. Adapters: `SupabaseFileRepository` (rows through `FileRowSchema`, `files_finalize` and
  `files_quota_used` via `rpc`), `InMemoryFileRepository`. Contract suite `fileRepositoryContract`.
- `StorageQuotaPolicy`: `limitBytes(orgId)`; `createStorageQuotaPolicy({ defaultBytes, resolve })`.
- `MetadataStripper`: `strip(bytes, contentType)`; `NoopMetadataStripper` on web. Supabase re-encodes
  every transformed image, so derived images carry no EXIF; originals keep theirs until the edge adapter
  exists.

## Use cases (`src/application`)

| Use case | Guard | Effect |
| --- | --- | --- |
| `RequestUpload` | org purposes: `requireOrganization` + `file.upload` + quota; user purposes: `requireActor` | validates, builds path, signed upload URL, inserts `pending` row |
| `FinalizeUpload` | write access | confirms bytes with storage, re-checks size/type, `pending → ready`, `FileUploaded`; idempotent once ready |
| `GetFileUrl` | public ready: anyone; private: read access | public URL or signed URL (TTL default 15 min, cap 7 days) with optional image transform |
| `AttachFile` | write access | sets `(ownerType, ownerId)` |
| `DeleteFile` | write access | soft delete |
| `ListFilesForOwner` | `requireOrganization` | page of files for one owner, newest first |
| `PurgeDeletedFiles` | service role or platform admin | deletes bytes then rows past the grace period |
| `GetFileQuery` | read access | one DTO |
| `GetStorageUsageQuery` | `requireOrganization` | used / limit / remaining |

Access rules (`src/application/access.ts`, mirrored by `app.files_writable` and the RLS policies):
read = public ready, owner, member of the file's organization, platform admin; write = owner for
user files, `file.upload` in the file's organization for organization files, platform admin.
`file.upload` is the single permission for upload, attach and delete.

Composition: `createFilesModule(deps)`, `createInMemoryFiles(options)`, `createSupabaseFiles(options)`.

## State machine

```mermaid
stateDiagram-v2
  [*] --> pending: RequestUpload
  pending --> ready: FinalizeUpload (files_finalize, FileUploaded)
  pending --> deleted: DeleteFile
  ready --> deleted: DeleteFile
  deleted --> [*]: PurgeDeletedFiles (bytes, then row)
```

## Main flow

```mermaid
sequenceDiagram
  participant C as Client
  participant UC as RequestUpload / FinalizeUpload
  participant R as FileRepository
  participant S as FileStorage (Supabase Storage)
  participant DB as Postgres
  C->>UC: RequestUpload(purpose, contentType, sizeBytes)
  UC->>UC: validateUpload, permission, quota
  UC->>S: createUploadUrl(bucket, path)
  UC->>R: insert(pending row)
  UC-->>C: fileId, uploadUrl, token
  C->>S: PUT bytes (storage policy: pending intent row must exist)
  C->>UC: FinalizeUpload(fileId)
  UC->>S: finalizeUpload(ref) → size, contentType, etag
  UC->>UC: re-check size/type, StoredFile.finalize
  UC->>DB: rpc files_finalize → status ready + app.append_event(FileUploaded)
  UC-->>C: FileDto (ready)
```

## Tables and RLS

`public.files` (see migration for checks and comments). Indexes: `(organization_id, owner_type,
owner_id, created_at desc, id desc)` for owner listings, partial `(organization_id) include (size_bytes)`
for the quota sum, partial `(deleted_at)` for the purge job, `(owner_user_id)`, `(organization_id,
purpose, created_at desc)`.

| Policy | Who | Rule |
| --- | --- | --- |
| `files_select_members` | authenticated | owner, member of `organization_id`, platform admin |
| `files_select_public` | anon, authenticated | `visibility = 'public' and status = 'ready'` |
| `files_insert_uploaders` / `files_update_uploaders` | authenticated | `app.files_writable(organization_id, owner_user_id)` or platform admin |
| delete | none | soft delete via update; service role purges |

Storage (created only when `storage.buckets` exists): bucket `public-media` (public, 10 MB, image
types) and `private-docs` (private, 50 MB, images + pdf + csv/xlsx). `storage.objects` policies:
public bucket readable by anon; inserts/updates in either bucket only when `app.files_object_writable`
finds a pending intent row the caller may write; no read policy on `private-docs`, so bytes are
reachable only through signed URLs minted server-side with the service role.

SQL functions: `files_finalize(p_file_id, p_size, p_width, p_height, p_checksum)` (security definer,
permission check, row lock, `FILE_TOO_LARGE` / `INVALID_STATE_TRANSITION` / `NOT_FOUND` / `FORBIDDEN`
as `CODE: message`, appends `FileUploaded`), `files_quota_used(p_org)` (members and service only).
Helpers: `app.files_max_bytes`, `app.files_writable`, `app.files_object_writable`.

## Events

Published: `FileUploaded` v1 (`organizationId`, `fileId`, `ownerType`, `ownerId`, `contentType`,
`sizeBytes`, `visibility`). Consumed: none.

## Extension points

- `StorageQuotaPolicy.resolve` hook → `EntitlementService` once a storage limit key exists.
- `MetadataStripper` → Edge Function adapter that rewrites originals after `FileUploaded`.
- `PurgeDeletedFilesUseCase` → pg_cron + Edge Function schedule; add the stale-`pending` sweep there.
- `ImageUrlBuilder` → `next/image` loader and `srcset` for responsive public images without a round trip.
- `FileStorage.copy` → duplicating product media across organizations (marketplace, templates).

## Open items

- `TODO(later-storage-quota-entitlement)` (`src/domain/quota.ts`)
- `TODO(later-exif-strip-edge)` (`src/domain/ports.ts`, `src/infrastructure/noop-metadata-stripper.ts`)
- `TODO(later-files-cleanup-job)` (`src/application/purge-deleted-files.ts`)
- NEEDS.md: shared ESLint domain allow-list is unsatisfiable; local override in the package config.
