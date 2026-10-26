# files

Wave 1 · `@pravah/files` · migration `20261021010400_files.sql` · pgTAP `supabase/tests/files.sql` · ADR-0120, ADR-0121

## Responsibilities

- Validated upload intents: content type allow-list and size cap per purpose, quota per organization.
- Object storage behind the `FileStorage` port: signed upload URLs, signed expiring download URLs for
  private files, permanent public URLs, image transforms, delete, copy.
- The `files` row that every other module references by id, with an owner (`ownerType`, `ownerId`) the
  consuming module sets when it attaches the file to its own entity.
- Lifecycle: `pending` → `ready` (`FileUploaded`) → `deleted` (soft) → purged by the worker, which also
  sweeps upload intents that were never finalized.

Not responsible for: rendering images (apps use `ImageUrlBuilder`), stripping EXIF from originals
(`MetadataStripper` port, `TODO(later-exif-strip-edge)`), plan-aware quotas (`StorageQuotaPolicy` hook
and `app.files_quota_limit`, `TODO(later-storage-quota-entitlement)`), scheduling the purge
(`TODO(later-files-cleanup-job)`).

## Entities and invariants

`StoredFile` (`src/domain/file.ts`) is the only aggregate. Snapshot fields: `id`, `organizationId`,
`ownerUserId`, `bucket`, `path`, `contentType`, `fileName` (display only), `sizeBytes`, `width`,
`height`, `visibility`, `purpose`, `status`, `ownerType`, `ownerId`, `checksum`, `version`, audit dates
and actors, `deletedAt`.

| Invariant | Where enforced |
| --- | --- |
| Content type in the allow-list for the purpose; 0 < size ≤ cap (image 10 MB jpg/png/webp/avif, pdf 25 MB, csv/xlsx 50 MB) | `validateUpload`, `StoredFile.finalize`, `FinalizeUpload` (against storage), `files_finalize`, `app.files_max_bytes` checks |
| Visibility and bucket follow the purpose (`public-media` for logo/product_image/avatar/prize_image, `private-docs` otherwise) | `PURPOSE_RULES`, `files_bucket_matches_visibility` |
| `avatar` and `claim_upload` are user-owned, every other purpose organization-owned; a user file addressed to a business names an active organization | `StoredFile.create`, `files_user_purposes`, `files_owner_present`, `app.files_insertable` |
| Every file has an owner: `('organization', orgId)` or `('user', userId)` until attached; `ownerType` lower snake case | `validateOwnerRef`, `owner_type` check |
| Path `<orgId>/<purpose>/<fileId>.<ext>` or `users/<userId>/<purpose>/<fileId>.<ext>`, unique, no traversal; the owner folder comes from the ownership, never from a fallback | `buildStoragePath` (one branch per ownership), `isValidStoragePath`, `path` unique + check |
| Identity, location, type and purpose never change after insert, whoever writes | write guard `app.files_before_write` |
| Only `pending → ready` and `pending|ready → deleted`; `deleted` is terminal | `transition()`, `FileRepository.save` contract, write guard, `files_finalize` |
| Only `files_finalize` confirms an upload and records size, dimensions and checksum; clients attach and soft-delete | write guard (client roles), `FileRepository.save` contract |
| `deleted` ⇔ `deleted_at` set | `markDeleted`, `files_deleted_consistent` |
| Organization quota: Σ `size_bytes` of live organization-owned pending and ready rows ≤ limit (2 GB by default); user files never count | `RequestUpload` (declared size), `FinalizeUpload` (stored size, `StorageQuotaPolicy`), `files_finalize` (stored size, `app.files_quota_limit`, one finalize per organization at a time) |

## Ports (`src/domain/ports.ts`)

- `FileStorage`: `createUploadUrl(bucket, path, contentType, maxBytes)`, `finalizeUpload(ref)`,
  `getSignedUrl(ref, expiresInSeconds, transform?)`, `getPublicUrl(ref, transform?)`, `delete(ref)`,
  `copy(from, to)`. Adapters: `SupabaseFileStorage`, `InMemoryFileStorage` (token expiry against the
  injected `Clock`). Contract suite `fileStorageContract` runs against both. The port addresses objects
  (`ObjectRef`: bucket and path) where the brief writes `getSignedUrl(fileId, ...)`: rows live in
  `FileRepository`, and `GetFileUrl` resolves the id and checks the caller before it asks for a URL.
- `FileRepository`: `insert`, `findById` (`null` when absent or not readable), `findPublicRef` (public
  fields of a public, ready file, for any caller), `finalize` (unit of work: status flip + event), `save`
  (attach or soft delete, optimistic concurrency on `version`; never confirms an upload nor revives a
  deleted file), `listForOwner` (keyset on `created_at desc, id desc`), `quotaUsed`, `listDeletedBefore`,
  `listPendingBefore`, `remove`. Adapters: `SupabaseFileRepository` (rows through `FileRowSchema`,
  `files_finalize`, `files_quota_used` and `files_public_ref` via `rpc`), `InMemoryFileRepository`.
  Contract suite `fileRepositoryContract` runs against both (the Supabase one over an in-process
  PostgREST fake that mirrors the write guard).
- `StorageQuotaPolicy`: `limitBytes(orgId)`; `createStorageQuotaPolicy({ defaultBytes, resolve })`.
- `MetadataStripper`: `strip(bytes, contentType)`; `NoopMetadataStripper` on web. Supabase re-encodes
  every transformed image, so derived images carry no EXIF; originals keep theirs until the edge adapter
  exists.

The contract suites import Vitest and live in `src/infrastructure/__contracts__/`; they are not exported
from `src/index.ts`, so importing the package never loads Vitest.

## Use cases (`src/application`)

| Use case | Guard | Effect |
| --- | --- | --- |
| `RequestUpload` | org purposes: `requireOrganization` + `file.upload` + quota on the declared size; user purposes: `requireActor` | validates, builds the path, inserts the `pending` row, then mints the signed upload URL; if minting fails the intent is withdrawn (soft-deleted) at once |
| `FinalizeUpload` | signed-in caller with write access | refuses a deleted intent before touching storage; confirms the bytes with storage; re-checks size (> 0, ≤ cap), type and the organization quota against the stored size; `pending → ready` and `FileUploaded` through `files_finalize`; idempotent once ready |
| `GetFileUrl` | public ready file: anyone (from `findPublicRef`, no row read); otherwise a signed-in caller with read access, checked before the file's state is revealed | public URL, or signed URL (TTL default 15 min, cap 7 days), with optional image transform |
| `AttachFile` | signed-in caller with write access | sets `(ownerType, ownerId)` |
| `DeleteFile` | signed-in caller with write access | soft delete |
| `ListFilesForOwner` | `requireOrganization` | page of files for one owner of the session's organization, newest first |
| `PurgeDeletedFiles` | service role only | pass 1: bytes then rows of files deleted before the grace period; pass 2: the same for intents still `pending` after `pendingIntentTtlSeconds` (24 h) |
| `GetFileQuery` | signed-in caller with read access | one DTO |
| `GetStorageUsageQuery` | `requireOrganization` | used / limit / remaining |

Access rules (`src/application/access.ts`, mirrored by `app.files_writable` and the RLS policies):
read = user owner, member of the file's organization (the session's), platform admin; write = owner for
user files, `file.upload` in the file's organization for organization files, platform admin.
`file.upload` is the single permission for upload, attach and delete. Anonymous callers are refused
before any row read (`loadFile`). The service role is recognised by `isServiceContext` (no actor, every
permission; the convention billing-plans and accounting use, NEEDS.md) and is accepted only by
`PurgeDeletedFiles`.

## Composition and clients

`createFilesModule(deps)` wires the use cases over any adapters; `createInMemoryFiles(options)` is the
test and demo wiring; `createSupabaseFiles({ storageClient, dbClient, ids, clock?, quota?,
metadataStripper?, config? })` is production. Bytes and rows deliberately use different clients
(ADR-0121). Both options accept a real `SupabaseClient`; the adapters narrow it once to the structural
types in `src/infrastructure/supabase-client.ts` (`FilesStorageClient`, `FilesDbClient`).

| Runtime | `storageClient` → `SupabaseFileStorage` | `dbClient` → `SupabaseFileRepository` |
| --- | --- | --- |
| Web server action or route handler, signed-in user | the shared service-role client | the request's session client (user JWT) |
| Web public pages (visitor) | the shared service-role client | the anon-key client: `files_public_ref` answers, every row read is refused |
| Edge Function serving the mobile app | the service-role client | a client carrying the caller's JWT |
| Worker (purge job) | the service-role client | the service-role client (hard-deletes rows across tenants) |

`storageClient` must be the service role: `private-docs` has no read policy, so only it can sign download
URLs and read object metadata. It never touches rows. `dbClient` must be the caller's identity so that
RLS and `files_finalize` check every row the use cases touch; only workers pass the service role there.
Because the intent row is written before the upload URL is minted, a user-scoped storage client would
also pass the storage insert policy, but nothing in the module relies on that.

## State machine

```mermaid
stateDiagram-v2
  [*] --> pending: RequestUpload (row, then signed URL)
  pending --> ready: FinalizeUpload (files_finalize, FileUploaded)
  pending --> deleted: DeleteFile, URL not minted
  ready --> deleted: DeleteFile
  pending --> [*]: PurgeDeletedFiles after pendingIntentTtlSeconds (bytes, then row)
  deleted --> [*]: PurgeDeletedFiles after purgeGraceSeconds (bytes, then row)
```

## Main flow

```mermaid
sequenceDiagram
  participant C as Client
  participant UC as RequestUpload / FinalizeUpload
  participant R as FileRepository (dbClient, RLS)
  participant S as FileStorage (storageClient, service role)
  participant DB as Postgres
  C->>UC: RequestUpload(purpose, contentType, sizeBytes, fileName?)
  UC->>UC: validateUpload, permission, quota (declared size)
  UC->>R: insert pending row (files_insert_uploaders)
  UC->>S: createUploadUrl(bucket, path)
  alt minting fails
    UC->>R: save soft-deleted row (reservation released)
    UC-->>C: FILE_STORAGE_FAILURE
  else minted
    UC-->>C: fileId, uploadUrl, token
  end
  C->>S: PUT bytes to the signed URL (bucket MIME and size limits)
  C->>UC: FinalizeUpload(fileId)
  UC->>R: findById (RLS)
  UC->>UC: write access, state guard (a deleted intent never reaches storage)
  UC->>S: finalizeUpload(ref): size, contentType, etag
  UC->>UC: size > 0, cap, type, quota (stored size, StorageQuotaPolicy)
  UC->>DB: rpc files_finalize: stored object, cap, quota under lock, status ready, FileUploaded
  UC-->>C: FileDto (ready)
```

## Tables and RLS

`public.files` (see the migration for checks and comments). `file_name` keeps the uploader's display name
(1 to 255 characters, no control characters); paths and content types never use it.

| Policy or grant | Who | Rule |
| --- | --- | --- |
| `files_select_members` | authenticated | user owner (`owner_user_id = auth.uid()`), member of `organization_id`, platform admin |
| `files_insert_uploaders` | authenticated | `app.files_insertable(organization_id, owner_user_id)` or platform admin |
| `files_update_uploaders` | authenticated | `app.files_writable(organization_id, owner_user_id)` or platform admin |
| delete | nobody | soft delete through update; the purge worker (service role) hard-deletes |
| table privileges | anon | none: revoked explicitly, because Supabase's default privileges grant them |

No row is readable anonymously or across tenants, whatever its visibility (ADR-0121). The public read path
is `files_public_ref`, which returns the public fields of one public, ready file by id.

Write guard `app.files_before_write` (before insert or update, all writers): identity columns are fixed;
status follows the state machine; client writes (PostgREST as `anon` or `authenticated`) may insert only
`pending` intents without dimensions or checksum, may never set `ready` (`INVALID_STATE_TRANSITION`) and
may never change `size_bytes`, `width`, `height`, `checksum` or `file_name` (`VALIDATION_FAILED`); the
writer is stamped from the JWT into `created_by` / `updated_by`. Security definer functions such as
`files_finalize` run as their owner and are not client writes.

Indexes, each with an `-- explain:` comment: `(organization_id, owner_type, owner_id, created_at desc,
id desc)` for owner listings; partial `(owner_user_id)` for the owner branch of `files_select_members`;
partial `(organization_id) include (size_bytes)` over live organization-owned rows for the quota sums;
partial `(deleted_at)` for the purge pass; partial `(created_at)` over `pending` rows for the stale-intent
sweep.

Storage (installed by `app.files_install_storage()` only where `storage.buckets` exists): bucket
`public-media` (public, 10 MB, image types) and `private-docs` (private, 50 MB, images, pdf, csv, xlsx).
`storage.objects` policies: inserts and updates in either bucket only while `app.files_object_writable`
finds a pending intent the caller may write (or the caller is a platform admin). There is no read policy
at all: public bytes are served by the public URL endpoints, which do not consult RLS (a select policy
would only let anyone list the bucket and harvest ids from paths), and private bytes only through signed
URLs minted with the service role. pgTAP runs the installer and these policies against stand-in storage
tables.

## SQL functions

| Function | Execute | What it does |
| --- | --- | --- |
| `files_finalize(p_file_id, p_size, p_width, p_height, p_checksum)` → row as jsonb | authenticated, service_role | security definer; row lock; write access (skipped for the service role); `pending` only; where storage exists the stored object decides size and type; cap; organization quota under a per-organization advisory lock; status `ready`; `app.append_event('FileUploaded', 1, ...)` |
| `files_quota_used(p_org)` → bigint | authenticated (members, platform admins), service_role | bytes of live organization-owned pending and ready files |
| `files_public_ref(p_file_id)` → jsonb or null | anon, authenticated, service_role | `id`, `bucket`, `path`, `content_type`, `width`, `height` of a public, ready, live file |

Helpers: `app.files_max_bytes` (cap per type, used by the checks), `app.files_quota_limit` (2 GB, called
only from `files_finalize`), `app.files_writable`, `app.files_insertable`, `app.files_object_writable`
(policy predicates, executable by authenticated), `app.files_install_storage` (migration owner only).
Every code the migration raises (`NOT_FOUND`, `FORBIDDEN`, `UNAUTHENTICATED`, `VALIDATION_FAILED`,
`INVALID_STATE_TRANSITION`, `FILE_TOO_LARGE`, `FILE_OBJECT_MISSING`, `FILE_CONTENT_TYPE_MISMATCH`,
`FILE_QUOTA_EXCEEDED`) maps to a domain error in `mapSupabaseError`.

## Events

Published: `FileUploaded` v1 (`organizationId`, `fileId`, `ownerType`, `ownerId`, `contentType`,
`sizeBytes`, `visibility`), appended by `files_finalize` in the same transaction; the Supabase adapter
drops its in-process copy, the in-memory repository publishes it. Consumed: none.

## Extension points

- `StorageQuotaPolicy.resolve` and `app.files_quota_limit` → the plan's storage limit once billing-plans
  exposes one.
- `MetadataStripper` → Edge Function adapter that rewrites originals after `FileUploaded`.
- `PurgeDeletedFilesUseCase` → pg_cron + Edge Function schedule (both passes are built).
- `ImageUrlBuilder` → `next/image` loader and `srcset` for public images without a round trip.
- `FileStorage.copy` → duplicating product media across organizations (marketplace, templates).
- Worker-side uploads and URLs (generated invoice PDFs, notification links): the use cases need a
  signed-in actor except `PurgeDeletedFiles`; a worker can use `module.deps` with service-role clients
  today, or a service-context path can be added to the use cases when the first consumer needs it.

## Tests

- Unit (Vitest): domain rules and the validation matrix, every use case over the in-memory adapters, both
  contract suites over both adapters, Supabase adapters and error mapping over the PostgREST and storage
  fakes, and `supabase-composition.test.ts` for the two-client wiring (row before URL, nothing minted for
  an intent RLS refuses, withdrawal when minting fails, anonymous public URLs without a row read, real
  `createClient(...)` instances for both clients).
- pgTAP: isolation for owners, a viewer without `file.upload`, customers (including claims addressed to
  another or to a suspended organization), platform admins and `anon`; the exact policy set and `anon`'s
  empty privileges; the public lookup; the write guard; `files_finalize` transitions, event and quota;
  constraints; `files_quota_used`; buckets and object policies over stand-in storage tables.

## Open items

- `TODO(later-storage-quota-entitlement)` (`src/domain/quota.ts`, `app.files_quota_limit`): plan-aware
  limits. Until then the 2 GB default is defined in both places and the effective limit is the smaller
  (NEEDS.md 1).
- `TODO(later-exif-strip-edge)` (`src/domain/ports.ts`, `src/infrastructure/noop-metadata-stripper.ts`).
- `TODO(later-files-cleanup-job)` (`src/application/purge-deleted-files.ts`): nothing schedules the purge
  yet. Known exposure until it runs: a soft-deleted public file stays reachable at its permanent public
  URL, a signed URL minted before a delete stays valid until it expires (at most 7 days), and an
  abandoned intent keeps its declared-size reservation and any bytes a client PUT.
- Kept deliberately: a withdrawn intent (URL not minted) is soft-deleted, not hard-deleted, because a
  client-facing delete policy would let a client orphan bytes it uploaded to a pending intent (ADR-0121).
- Kept deliberately: customers may address claim uploads to any active organization (ADR-0120); which
  claims a business must review, and rate limits, belong to rewards.
- The storage object policies run in pgTAP against stand-in tables only; the production wiring signs URLs
  with the service role, so the policies matter only for direct uploads with a user's JWT.
- The per-organization quota lock is not exercised concurrently by pgTAP (one session).
- Lint uses the shared `moduleConfig` unchanged; there is no local override. The domain-import allow-list
  problem met in wave 1 was fixed in `@pravah/config` (see `docs/modules/_briefs/_common.md`, Lessons
  from wave 1).
