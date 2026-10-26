import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListModerationQueueInputSchema,
  type ListModerationQueueInput,
  type ModerationPageDto,
} from '../../contracts/moderation';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toModerationCaseDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/** Reports by subject type: the open queue oldest first, decided cases newest first. */
export class ListModerationQueueQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'moderation'>) {}

  async execute(
    input: ListModerationQueueInput,
    ctx: ActorContext,
  ): AsyncResult<ModerationPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListModerationQueueInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.moderation.list(
      {
        status: parsed.value.status,
        subjectType: parsed.value.subjectType,
        organizationId:
          parsed.value.organizationId === undefined
            ? undefined
            : asId<'OrganizationId'>(parsed.value.organizationId),
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toModerationCaseDto));
  }
}
