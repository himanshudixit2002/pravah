import {
  CommonErrors,
  err,
  ok,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type Result,
} from '@pravah/kernel';
import { PERMISSION_FILE_UPLOAD } from './deps';
import { FileErrors } from '../domain/errors';
import { type StoredFile } from '../domain/file';
import { type FileRepository } from '../domain/ports';
import { type FileId } from '../domain/types';

/**
 * Who may read a file *row*: its owner, a member of its organization or a platform admin. Mirrors the
 * `files_select_members` policy exactly. Visibility does not widen it: public visibility makes the
 * bytes public (`files_public_ref` hands out their location), never the row with its organization,
 * owner, checksum and size.
 */
export function requireReadAccess(ctx: ActorContext, file: StoredFile): Result<void> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.isPlatformAdmin || file.isOwnedBy(ctx.actorId) || file.belongsTo(ctx.organizationId)) {
    return ok();
  }
  return err(CommonErrors.Forbidden({ fileId: file.id }));
}

/**
 * User-owned files are written only by their owner; organization files by members holding
 * `file.upload` in the organization the session is bound to. Mirrors `app.files_writable` in SQL.
 */
export function requireWriteAccess(ctx: ActorContext, file: StoredFile): Result<void> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  if (ctx.isPlatformAdmin) return ok();
  if (file.ownerUserId !== null) {
    return file.isOwnedBy(ctx.actorId) ? ok() : err(CommonErrors.Forbidden({ fileId: file.id }));
  }
  if (!file.belongsTo(ctx.organizationId)) return err(CommonErrors.Forbidden({ fileId: file.id }));
  return requirePermission(ctx, PERMISSION_FILE_UPLOAD);
}

/**
 * The platform's convention for the service role (workers, edge functions, event handlers): a context
 * with every permission and no user. Owners also hold `'*'`, but always with an actor id. The kernel
 * has no helper for this yet (NEEDS.md); `billing-plans` and `accounting` use the same rule.
 */
export function isServiceContext(ctx: ActorContext): boolean {
  return ctx.actorId === null && ctx.permissions === '*';
}

/**
 * Worker-only use cases. They span every tenant and hard-delete rows, which no RLS policy allows, so
 * they run with the service role (and its client); a platform admin triggers them through the worker.
 */
export function requireServiceRole(ctx: ActorContext): Result<void> {
  if (isServiceContext(ctx)) return ok();
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  return err(CommonErrors.Forbidden({ reason: 'service role only' }));
}

/**
 * Loads a row the caller can see, or `FileErrors.NotFound`. Anonymous callers are refused before any
 * read: no row is readable without a session (public bytes are located through `findPublicRef`), and
 * refusing here gives the same answer whether or not the store would have raised a privilege error.
 */
export async function loadFile(
  repository: FileRepository,
  id: FileId,
  ctx: ActorContext,
): AsyncResult<StoredFile> {
  if (ctx.actorId === null) return err(CommonErrors.Unauthenticated());
  const found = await repository.findById(id);
  if (!found.ok) return found;
  return found.value === null ? err(FileErrors.NotFound({ fileId: id })) : ok(found.value);
}
