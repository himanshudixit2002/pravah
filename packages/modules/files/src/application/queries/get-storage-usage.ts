import { ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type FilesDeps } from '../deps';
import { type GetStorageUsageInput } from '../../contracts/commands';
import { type StorageUsageDto } from '../../contracts/file-dto';

/** Quota headroom for the organization the session is bound to. */
export class GetStorageUsageQuery {
  constructor(private readonly deps: FilesDeps) {}

  async execute(_input: GetStorageUsageInput, ctx: ActorContext): AsyncResult<StorageUsageDto> {
    const organization = requireOrganization(ctx);
    if (!organization.ok) return organization;
    const used = await this.deps.repository.quotaUsed(organization.value);
    if (!used.ok) return used;
    const limitBytes = await this.deps.quota.limitBytes(organization.value);
    return ok({
      organizationId: organization.value,
      usedBytes: used.value,
      limitBytes,
      remainingBytes: limitBytes === null ? null : Math.max(0, limitBytes - used.value),
    });
  }
}
