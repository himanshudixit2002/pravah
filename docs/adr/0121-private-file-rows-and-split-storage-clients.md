# ADR-0121: File rows stay private; bytes and rows use separate clients

Status: Accepted · Date: 2026-10-26 · Area: files (amends ADR-0120 decision 3; affects every module that stores files and both apps' composition roots)

## Context

ADR-0120 made `public-media` rows readable by anonymous users once `ready`, so that storefronts could
build URLs. The review of the first implementation showed the cost: an anonymous `select * from files`
listed the public rows of every tenant with `organization_id`, `owner_user_id`, `created_by`, `owner_id`
(product ids), checksum and size, and any member of organization B could read organization A's public
rows. The same review found that `createSupabaseFiles` took one client for storage and rows, which no
wiring could satisfy: a user-scoped client cannot sign `private-docs` URLs (the bucket has no read
policy) and was refused by the storage insert policy because the upload URL was minted before the intent
row existed, while a service-role client bypassed every RLS policy and `files_finalize`'s permission
check.

## Decision

1. **Rows are private to their tenant, whatever the visibility.** A `files` row is readable only by its
   user owner, members of its organization and platform admins (`files_select_members`). `anon` holds no
   privilege on the table; it is revoked explicitly because Supabase's default privileges grant it.
   Public *bytes* stay public through the public bucket.
2. **The public read path is a column-limited lookup.** `files_public_ref(p_file_id)` (security definer,
   executable by `anon`) returns `id`, `bucket`, `path`, `content_type`, `width` and `height` of a public,
   ready, live file and `null` for anything else: no listing, no tenant, uploader, checksum or size.
   `GetFileUrl` asks it first (port: `FileRepository.findPublicRef`), so storefronts using the anon key
   and members alike get public URLs without reading a row. The path is part of the public URL anyway.
3. **Bytes and rows use separate clients.** `createSupabaseFiles({ storageClient, dbClient })`:
   `SupabaseFileStorage` receives the service-role client (server-only) to sign upload and download URLs,
   read object metadata and delete bytes; `SupabaseFileRepository` receives the caller's client (user JWT,
   or the anon key for visitors) so RLS and `files_finalize` check every row. Workers (the purge job) pass
   the service-role client as both.
4. **Intent row first, then the URL.** `RequestUpload` inserts the pending row under RLS before it asks
   storage for the signed upload URL, so the storage insert policy (`app.files_object_writable`) passes
   even for a user-scoped storage client and an intent RLS refuses never gets a URL. If minting fails, the
   intent is withdrawn at once with the module's delete (a soft delete): its quota reservation is
   released, it can no longer receive bytes, and the purge job removes the row with the other deleted
   rows. A hard delete would need a client-facing delete policy, and that policy would let a client
   orphan bytes it had already put on a pending intent, outside every quota and sweep.
5. **The database guards what clients may write.** Clients (PostgREST as `anon` or `authenticated`) may
   only create pending intents, attach a file (`owner_type`, `owner_id`) and soft-delete it. Only
   `files_finalize` confirms an upload: it checks the stored object (size, type), the cap and the
   organization quota (`app.files_quota_limit`, 2 GB until plans carry a storage limit) under a
   per-organization lock, then flips the status and appends `FileUploaded`. Identity columns never
   change, and `deleted` is terminal for every writer.
6. **Purging is service-role work.** `PurgeDeletedFiles` accepts only the service context; no RLS policy
   lets anyone else hard-delete rows, so an RLS-scoped run would remove bytes and keep their rows.

## Alternatives

- Keep anonymous row reads through a view with fewer columns: still enumerable (every public file of every
  tenant) and a second read model to keep in sync; rejected for the by-id lookup.
- Mint public URLs only server-side with the service role: every storefront render would need a
  privileged round trip for data that is public; the lookup gives the same answer with the anon key.
- One client per composition root (the first implementation): no single client satisfies both storage
  and RLS; rejected.
- Hard-delete withdrawn intents through a client delete policy: see decision 4; rejected.

## Consequences

- Consumers call `GetFileUrl` (or `files_public_ref` with `ImageUrlBuilder`) for public images; they
  cannot select other tenants' public rows.
- Apps build the files module per request from the shared service-role storage client and the request's
  own client. Browser and mobile code never hold the service-role key: they call a server action or an
  Edge Function that runs the use cases.
- `storage.objects` has no read policy at all, so neither bucket can be listed. The brief's "public
  bucket readable by anon" is met by the bucket's public flag, which public URLs use without RLS.
- The quota limit is defined twice (TypeScript `DEFAULT_STORAGE_QUOTA_BYTES`, SQL `app.files_quota_limit`)
  until billing-plans exposes a storage limit; the effective limit is the smaller of the two.
