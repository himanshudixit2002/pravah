# ADR-0120: Files have an owner, two buckets and signed private access

Status: Accepted, decision 3 amended by ADR-0121 (2026-10-26) · Date: 2026-10-21 · Area: files (consumed by catalog, identity, organizations, rewards, sales, purchasing, engagement, marketplace, platform-admin)

## Context

Nine modules store files (logos, product images, avatars, invoice PDFs, claim uploads, verification
documents, receipts, prize images, exports). Each needs to know who may see the bytes, how to reference
a file from its own rows and how deletion works, without re-implementing storage rules.

## Decision

1. **One `files` row per object, referenced by id.** Modules store `file_id uuid` columns (for example
   `organizations.logo_file_id`) and never bucket paths. The row carries `owner_type` / `owner_id`;
   a module attaches a file to its entity with `AttachFile` (or passes `owner` on `RequestUpload`) and
   lists an entity's files with `ListFilesForOwner`. Until attached, the owner is the organization or
   the user that uploaded it.
2. **Purpose decides everything.** Allowed types, size cap, bucket and ownership are a function of the
   `purpose` (`PURPOSE_RULES`), re-checked by table constraints. New purposes are added to the enum,
   the rules table and the check constraint together.
3. **Two buckets.** `public-media` (logos, product and prize images, avatars) serves bytes to anyone.
   *Amended by ADR-0121:* its rows are not readable anonymously or across tenants; storefronts locate the
   bytes of a public, ready file through the column-limited lookup `files_public_ref`. `private-docs`
   has no read policy: bytes are reachable only through signed, expiring URLs minted server-side
   (`GetFileUrl`, service-role client), after the use case checked the caller may read the row.
4. **Uploads are intents.** A storage object may be written only while a `pending` row names its path
   and the caller may write that row (`app.files_object_writable`). `FinalizeUpload` re-validates size
   and type against what storage holds and emits `FileUploaded` from `files_finalize`.
5. **`file.upload` is the only file permission.** It gates upload, attach and delete on the organization
   side; user files are written by their owner only. Deletion is soft; a service-role job purges bytes
   and rows after a grace period, so consuming modules must tolerate `status = 'deleted'` rows.

## Alternatives

- Per-module buckets and policies: more surface to test for isolation, duplicated allow-lists; rejected.
- Rows readable only by members, public URLs computed from stored paths in each module: leaks the path
  convention into every module; rejected. (ADR-0121 keeps rows members-only but serves the path through
  `files_public_ref`, so the convention still stays inside this module.)
- A `file.delete` permission: the foundation's system roles were computed at migration time and would
  not include it; `file.upload` already expresses "manages files"; rejected for now.

## Consequences

- Consumers call `GetFileUrl` (or `ImageUrlBuilder` for public images) rather than building URLs.
- Customer-facing uploads (claims) are user-owned rows that also carry the business's `organization_id`,
  so both the customer and the business read them while only the customer writes them.
- Quota is per organization over organization-owned files; user files do not count.
