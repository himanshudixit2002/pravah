import { asId, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type OrganizationLookup } from '../../domain/ports';
import { type NotificationService, type NotifyReport } from '../notification-service';

export interface NotifyMemberInvitedInput {
  readonly organizationId: string;
  /** The invitee's existing account. Invites to people without an account are emailed by organizations. */
  readonly userId: string;
  readonly roleName: string;
  readonly invitedByName: string | null;
  readonly inviteUrl: string;
  readonly correlationId?: string;
}

export interface NotifyMemberInvitedDeps {
  readonly service: NotificationService;
  readonly organizations: OrganizationLookup;
}

/**
 * Called by organizations' `InviteMember` through the public API (the `MemberInvited` event lives in
 * that module's catalog; `createMemberInvitedHandler` wires it once published). Requires `team.manage`.
 */
export class NotifyMemberInvitedUseCase {
  constructor(private readonly deps: NotifyMemberInvitedDeps) {}

  async execute(input: NotifyMemberInvitedInput, ctx: ActorContext): AsyncResult<NotifyReport> {
    const permission = requirePermission(ctx, 'team.manage');
    if (!permission.ok) return permission;
    const organizationId = asId<'OrganizationId'>(input.organizationId);
    const organizations = await this.deps.organizations.findSummaries([organizationId]);
    if (!organizations.ok) return organizations;
    const organizationName = organizations.value.get(organizationId)?.name ?? 'Pravah';
    return this.deps.service.notify({
      templateKey: 'member.invited',
      params: {
        organizationId: input.organizationId,
        organizationName,
        roleName: input.roleName,
        invitedByName: input.invitedByName,
        inviteUrl: input.inviteUrl,
      },
      userId: asId<'UserId'>(input.userId),
      organizationId,
      dedupeKey: `member.invited:${input.organizationId}:${input.userId}`,
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
    });
  }
}
