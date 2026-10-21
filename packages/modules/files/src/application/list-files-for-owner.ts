import {
  normalizePageRequest,
  ok,
  pageOf,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type Page,
} from '@pravah/kernel';
import { type FilesDeps } from './deps';
import { toFileDto } from './dto';
import { type ListFilesForOwnerInput } from '../contracts/commands';
import { type FileDto } from '../contracts/file-dto';
import { validateOwnerRef } from '../domain/file';

/** Files attached to one entity of the organization the session is bound to, newest first. */
export class ListFilesForOwnerUseCase {
  constructor(private readonly deps: FilesDeps) {}

  async execute(input: ListFilesForOwnerInput, ctx: ActorContext): AsyncResult<Page<FileDto>> {
    const organization = requireOrganization(ctx);
    if (!organization.ok) return organization;
    const owner = validateOwnerRef(input.owner);
    if (!owner.ok) return owner;
    const page = await this.deps.repository.listForOwner({
      organizationId: organization.value,
      ownerType: owner.value.ownerType,
      ownerId: owner.value.ownerId,
      purpose: input.purpose,
      includeDeleted: input.includeDeleted,
      page: normalizePageRequest({ limit: input.limit, cursor: input.cursor }),
    });
    if (!page.ok) return page;
    return ok(pageOf(page.value.items.map(toFileDto), page.value.nextCursor, page.value.total));
  }
}
