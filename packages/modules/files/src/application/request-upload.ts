import {
  asId,
  err,
  ok,
  requireActor,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { PERMISSION_FILE_UPLOAD, type FilesDeps } from './deps';
import { type RequestUploadInput, type RequestUploadOutput } from '../contracts/request-upload';
import { StoredFile } from '../domain/file';
import { checkQuota } from '../domain/quota';
import { buildStoragePath } from '../domain/storage-path';
import { validateUpload, type UploadSpec } from '../domain/upload-policy';

type Ownership =
  | {
      readonly ownership: 'organization';
      readonly organizationId: OrganizationId;
      readonly ownerUserId: null;
    }
  | {
      readonly ownership: 'user';
      readonly organizationId: OrganizationId | null;
      readonly ownerUserId: UserId;
    };

/**
 * Validates an upload intent against the type/size matrix, reserves quota, creates the pending row and
 * returns a signed upload URL. The client PUTs the bytes, then calls `FinalizeUpload`.
 */
export class RequestUploadUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: RequestUploadInput, ctx: ActorContext): AsyncResult<RequestUploadOutput> {
    const spec = validateUpload(input);
    if (!spec.ok) return spec;
    const ownership = await this.resolveOwnership(spec.value, input, ctx);
    if (!ownership.ok) return ownership;

    const fileId = this.deps.ids.next<'FileId'>();
    const owner = ownership.value;
    const pathTail = { purpose: spec.value.purpose, fileId, extension: spec.value.extension };
    const path = buildStoragePath(
      owner.ownership === 'user'
        ? { ownership: 'user', ownerUserId: owner.ownerUserId, ...pathTail }
        : { ownership: 'organization', organizationId: owner.organizationId, ...pathTail },
    );
    const file = StoredFile.create({
      id: fileId,
      spec: spec.value,
      path,
      organizationId: owner.organizationId,
      ownerUserId: owner.ownerUserId,
      declaredSizeBytes: input.sizeBytes,
      fileName: input.fileName,
      owner: input.owner,
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!file.ok) return file;

    // The row first: storage admits bytes (and, for a user-scoped client, the signed upload URL itself)
    // only for a path that a pending intent the caller may write already names. A row whose URL could
    // not be minted is withdrawn straight away so it neither reserves quota nor waits for the sweep.
    const inserted = await this.deps.repository.insert(file.value);
    if (!inserted.ok) return inserted;
    const target = await this.deps.storage.createUploadUrl(
      spec.value.bucket,
      path,
      spec.value.contentType,
      spec.value.maxBytes,
    );
    if (!target.ok) {
      await this.withdraw(file.value, ctx);
      return target;
    }

    ctx.logger.info('files.upload_requested', {
      fileId,
      purpose: spec.value.purpose,
      bucket: spec.value.bucket,
    });
    return ok({
      fileId,
      uploadUrl: target.value.url,
      token: target.value.token,
      bucket: spec.value.bucket,
      path,
      contentType: spec.value.contentType,
      maxBytes: spec.value.maxBytes,
      expiresAt: target.value.expiresAt.toISOString(),
    });
  }

  /**
   * Soft-deletes an intent that never got its upload URL. Soft, not hard: the table has no delete policy
   * for callers under RLS, and the purge job already knows how to clear deleted rows. If even that fails
   * the stale-intent sweep collects the row once its TTL passes.
   */
  private async withdraw(file: StoredFile, ctx: ActorContext): Promise<void> {
    const deleted = file.markDeleted(ctx.clock.now(), ctx.actorId);
    const saved = deleted.ok ? await this.deps.repository.save(file) : deleted;
    if (!saved.ok) {
      ctx.logger.warn('files.upload_intent_orphaned', {
        fileId: file.id,
        code: saved.error.code,
      });
    }
  }

  private async resolveOwnership(
    spec: UploadSpec,
    input: RequestUploadInput,
    ctx: ActorContext,
  ): AsyncResult<Ownership> {
    if (spec.ownership === 'user') {
      const actor = requireActor(ctx);
      if (!actor.ok) return actor;
      return ok({
        ownership: 'user',
        organizationId:
          input.organizationId === undefined ? null : asId<'OrganizationId'>(input.organizationId),
        ownerUserId: actor.value,
      });
    }
    const organization = requireOrganization(ctx);
    if (!organization.ok) return organization;
    const permitted = requirePermission(ctx, PERMISSION_FILE_UPLOAD);
    if (!permitted.ok) return permitted;
    const quota = await this.checkOrganizationQuota(organization.value, input.sizeBytes);
    if (!quota.ok) return quota;
    return ok({ ownership: 'organization', organizationId: organization.value, ownerUserId: null });
  }

  private async checkOrganizationQuota(
    organizationId: OrganizationId,
    incomingBytes: number,
  ): Promise<Result<void>> {
    const used = await this.deps.repository.quotaUsed(organizationId);
    if (!used.ok) return used;
    const limitBytes = await this.deps.quota.limitBytes(organizationId);
    const checked = checkQuota({ usedBytes: used.value, limitBytes, incomingBytes });
    return checked.ok ? ok() : err(checked.error);
  }
}
