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

/** Public, ready files are readable by anyone; everything else needs the owner, a member or an admin. */
export function requireReadAccess(ctx: ActorContext, file: StoredFile): Result<void> {
  if (file.isPubliclyReadable) return ok();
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
 * Worker-side use cases span every tenant, so an organization owner's `'*'` is not enough: the service
 * role is the wildcard without a user or an organization, and platform admins are signed-in users.
 */
export function requireServiceOrAdmin(ctx: ActorContext): Result<void> {
  const isServiceRole =
    ctx.permissions === '*' && ctx.actorId === null && ctx.organizationId === null;
  if (isServiceRole || (ctx.isPlatformAdmin && ctx.actorId !== null)) return ok();
  return err(CommonErrors.Forbidden({ reason: 'service role or platform admin only' }));
}

export async function loadFile(repository: FileRepository, id: FileId): AsyncResult<StoredFile> {
  const found = await repository.findById(id);
  if (!found.ok) return found;
  return found.value === null ? err(FileErrors.NotFound({ fileId: id })) : ok(found.value);
}
