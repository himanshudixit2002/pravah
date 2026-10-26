import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListVerificationQueueInputSchema,
  type ListVerificationQueueInput,
  type VerificationPageDto,
} from '../../contracts/verification';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toVerificationDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** The verification queue: pending requests oldest first (or the decided history, newest first). */
export class ListVerificationQueueQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'verifications'>) {}

  async execute(
    input: ListVerificationQueueInput,
    ctx: ActorContext,
  ): AsyncResult<VerificationPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListVerificationQueueInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.verifications.list(
      {
        status: parsed.value.status,
        organizationId:
          parsed.value.organizationId === undefined
            ? undefined
            : asId<'OrganizationId'>(parsed.value.organizationId),
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toVerificationDto));
  }
}
