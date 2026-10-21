# files brief

Wave 1 · `@pravah/files` · migration `20261021010400_files.sql` · pgTAP `supabase/tests/files.sql` · LLD `docs/modules/files.md` · ADR range 0120-0121

## Scope (SPEC: File storage; Security → signed expiring URLs, uploads validated by type and size, metadata stripped)

A `FileStorage` port over Supabase Storage: upload intents (signed upload URLs), finalisation with validation, signed download URLs with expiry, public files (logos, product images) vs private (invoices PDFs, claim uploads, verification documents), image transformation URL builder, deletion, ownership (organization or user), attach-to-owner (`ownerType`, `ownerId`), quota per organization (bytes, from plan: use `EntitlementService` later—expose a `StorageQuotaPolicy` with a default 2 GB and a hook).

## Depends on

Foundation. Consumed by: catalog (product media), identity (avatars), organizations (logo, verification docs), rewards (claim uploads), sales (invoice PDFs), purchasing (receipt photos), engagement (prize images), marketplace (gallery), platform-admin.

## Public API (minimum)

- Ports: `FileStorage` (createUploadUrl(bucket, path, contentType, maxBytes), finalizeUpload, getSignedUrl(fileId, expiresInSeconds, transform?), getPublicUrl, delete, copy), `FileRepository`.
- Adapters: `SupabaseFileStorage` (buckets `public-media`, `private-docs`; uses `storage.from(bucket).createSignedUploadUrl / createSignedUrl / getPublicUrl(..., { transform })`), `InMemoryFileStorage`. Contract suite for `FileStorage`.
- Use cases: `RequestUpload` (validates content type allow-list and size by purpose: image ≤ 10 MB jpg/png/webp/avif, document ≤ 25 MB pdf, csv/xlsx ≤ 50 MB; returns upload URL + file id in `pending`), `FinalizeUpload` (marks `ready`, records size/dimensions if provided, emits `FileUploaded`), `GetFileUrl` (signed for private, public for public, with image transforms width/height/quality), `DeleteFile` (soft; storage object removed by the cleanup job), `ListFilesForOwner`, `AttachFile(ownerType, ownerId)`.
- `ImageUrlBuilder` helper producing `next/image`-friendly URLs with transform params.
- A `MetadataStripper` port with a `NoopMetadataStripper` (web) and documentation that Supabase image transforms drop EXIF; mark `TODO(later-exif-strip-edge)` for a server-side strip of originals.
- Contracts: `RequestUploadInput`, `FileDto`.

## Tables

- `files` (id, organization_id null, owner_user_id null, bucket, path unique, content_type, size_bytes, width, height, visibility public|private, purpose (logo|product_image|avatar|invoice_pdf|claim_upload|verification_doc|receipt|prize_image|import|export|other), status pending|ready|deleted, owner_type, owner_id, checksum, created/updated, deleted_at). Index (organization_id, owner_type, owner_id).
- Storage buckets created in the migration via `insert into storage.buckets` guarded by `to_regclass('storage.buckets') is not null` (the ephemeral test DB has no storage schema) — add RLS policies on `storage.objects` similarly guarded: public bucket readable by anon, writes by org members with `file.upload`; private bucket readable only by org members / owner via signed URLs (service role).

## RLS

`files`: org members read org files; owner reads own; `file.upload` inserts; platform admin all. Private file rows are visible, bytes are only reachable via signed URLs.

## SQL functions

- `files_finalize(p_file_id, p_size, p_width, p_height, p_checksum)` → status ready + event.
- `files_quota_used(p_org)` bytes.

## Tests

Validation matrix (type/size/purpose), signed URL expiry handling in the in-memory adapter (uses Clock), contract suite, handler-free. pgTAP: isolation, finalize transitions, quota sum.
