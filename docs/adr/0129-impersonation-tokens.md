# ADR-0129: "View as" uses hashed bearer tokens on top of the audit sessions

Status: Accepted · Date: 2026-10-26 · Area: platform-admin (affects audit, the web app's `buildActorContext`)

## Context

Support "view as" must be consented, time-boxed to 30 minutes and fully audited (SPEC, brief). The
audit module already owns `impersonation_sessions` (consent reference, reason, expiry, start and
end audit entries). The web app needs something to carry across requests that identifies the
session and lets `buildActorContext` act as the target user. The kernel `ActorContext` has no
impersonator field, and platform-admin may not change the kernel.

## Decision

1. **Bearer token, hash at rest.** `admin_start_impersonation` opens the audit session
   (`audit_start_impersonation(..., 30 min)`), generates a 256-bit token with core functions
   (`sha256` over two v4 UUIDs and the clock: no pgcrypto dependency, as in ADR-0053) and stores
   only `sha256(token)` in `impersonation_tokens` (one row per session). The raw token leaves the
   database once, in the start response; the web app keeps it in an http-only cookie, never in a
   URL. `WebCryptoTokenHasher` produces the same hex as SQL (pinned by a shared test vector).
2. **Validation is server-side and re-checked on every request.** `admin_validate_impersonation`
   accepts the service role (a server-side composition root) or the admin who started the session
   (another admin's session is refused). A token is valid while it is not ended, not expired, the
   audit session is not ended, the admin is still a platform admin and the target is still an
   active member of an onboarding or active business. Revoking an admin ends their open sessions.
3. **`ImpersonatedActorContext extends ActorContext`** with `impersonatorId`,
   `impersonationSessionId` and `impersonationExpiresAt`; `buildImpersonatedActorContext(grant,
   membership)` sets `actorId` to the target, the target's permissions and branches, and
   `isPlatformAdmin: false` (no admin powers inside the viewed session). Its logger carries the
   impersonator on every line.
4. **Every action is audited.** The web app's server-action wrapper calls
   `RecordImpersonatedAction` (with the admin's context or the service role) for each action of an
   impersonated request; it writes `platform.impersonation.action` in the target organization with
   the admin as actor and refuses invalid or expired tokens. Start and end are audited by the audit
   module (`platform.impersonation.started` / `.ended`).
5. **The database session stays the admin's.** RLS sees the admin, who reads the business's rows
   through the platform-admin arm of the policies but cannot write as a member. "View as" is a
   read-mostly support tool; writes on behalf of a user are out of scope.

## Alternatives

- *Signed JWT minted for the target user*: real write access as the user and no server-side
  revocation; rejected for a support tool.
- *Storing the token in clear*: anyone reading the table (or a backup) could replay sessions.
- *Extending the kernel `ActorContext`*: a shared-package change for one feature; the interface
  extension is enough and keeps the kernel stable.

## Consequences

- `buildActorContext` makes one RPC per impersonated request; the 30-minute box and the revocation
  checks make caching unnecessary.
- The web app owns the cookie and calls `RecordImpersonatedAction` from its action wrapper.
- Ending a session (banner or console) is immediate; expiry needs no job.
