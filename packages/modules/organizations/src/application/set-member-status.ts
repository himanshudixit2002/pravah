import { ok, requirePermission, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type MemberDto } from '../contracts/dtos';
import { MemberRefInputSchema, type MemberRefInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toMemberDto } from './dto';
import { guardOwner, loadMember } from './member-access';
import { parseInput } from './validate';

type MemberStatusDeps = Pick<OrganizationsDeps, 'organizations' | 'memberships' | 'roles'>;

async function setStatus(
  deps: MemberStatusDeps,
  input: MemberRefInput,
  ctx: ActorContext,
  action: 'suspend' | 'reactivate',
): AsyncResult<MemberDto> {
  const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
  if (!allowed.ok) return allowed;
  const parsed = parseInput(MemberRefInputSchema, input);
  if (!parsed.ok) return parsed;
  const member = await loadMember(deps, ctx, parsed.value.memberId);
  if (!member.ok) return member;
  const version = checkVersion(
    member.value.membership.props.version,
    parsed.value.expectedVersion,
    'member',
  );
  if (!version.ok) return version;
  if (action === 'suspend') {
    const guarded = await guardOwner(deps, member.value.organization.id, member.value, 'suspend');
    if (!guarded.ok) return guarded;
  }
  const moved =
    action === 'suspend' ? member.value.membership.suspend() : member.value.membership.reactivate();
  if (!moved.ok) return moved;
  const saved = await deps.memberships.save(member.value.membership);
  if (!saved.ok) return saved;
  return ok(toMemberDto(saved.value, member.value.role));
}

/** Blocks a member's access without deleting history. Not for the account owner or the last owner. */
export class SuspendMemberUseCase {
  constructor(private readonly deps: MemberStatusDeps) {}

  execute(input: MemberRefInput, ctx: ActorContext): AsyncResult<MemberDto> {
    return setStatus(this.deps, input, ctx, 'suspend');
  }
}

export class ReactivateMemberUseCase {
  constructor(private readonly deps: MemberStatusDeps) {}

  execute(input: MemberRefInput, ctx: ActorContext): AsyncResult<MemberDto> {
    return setStatus(this.deps, input, ctx, 'reactivate');
  }
}
