import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ListAdminActionsInputSchema,
  type AdminActionPageDto,
  type ListAdminActionsInput,
} from '../../contracts/operations';
import { requireAdmin } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { mapPage, toAdminActionDto } from '../dto';
import { pageRequestOf, parseInput } from '../validate';

/**
 * The fast admin audit view (`platform_admin_actions`), newest first. The full, immutable record
 * with before/after snapshots stays in the audit module's log.
 */
export class ListAdminActionsQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'actions'>) {}

  async execute(input: ListAdminActionsInput, ctx: ActorContext): AsyncResult<AdminActionPageDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ListAdminActionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.actions.list(
      {
        adminUserId:
          parsed.value.adminUserId === undefined
            ? undefined
            : asId<'UserId'>(parsed.value.adminUserId),
        organizationId:
          parsed.value.organizationId === undefined
            ? undefined
            : asId<'OrganizationId'>(parsed.value.organizationId),
        actionPrefix: parsed.value.actionPrefix,
      },
      pageRequestOf(parsed.value),
    );
    if (!page.ok) return page;
    return ok(mapPage(page.value, toAdminActionDto));
  }
}
