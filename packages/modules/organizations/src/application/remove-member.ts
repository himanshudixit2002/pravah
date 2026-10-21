import { ok, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { RemoveMemberInputSchema, type RemoveMemberInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { publishFrom } from './events';
import { guardOwner, loadMember } from './member-access';
import { parseInput } from './validate';

/** Deletes the seat. The owner of record and the last owner are protected. Publishes `MemberRemoved`. */
export class RemoveMemberUseCase {
  constructor(
    private readonly deps: Pick<
      OrganizationsDeps,
      'organizations' | 'memberships' | 'roles' | 'publisher' | 'ids'
    >,
  ) {}

  async execute(input: RemoveMemberInput, ctx: ActorContext): AsyncResult<void> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(RemoveMemberInputSchema, input);
    if (!parsed.ok) return parsed;
    const member = await loadMember(this.deps, ctx, parsed.value.memberId);
    if (!member.ok) return member;
    if (parsed.value.expectedVersion !== undefined) {
      const version = checkVersion(
        member.value.membership.props.version,
        parsed.value.expectedVersion,
        'member',
      );
      if (!version.ok) return version;
    }
    const guarded = await guardOwner(
      this.deps,
      member.value.organization.id,
      member.value,
      'remove',
    );
    if (!guarded.ok) return guarded;
    member.value.membership.remove();
    const removed = await this.deps.memberships.remove(member.value.membership);
    if (!removed.ok) return removed;
    await publishFrom(this.deps.publisher, this.deps.ids, ctx, [member.value.membership]);
    return ok();
  }
}
