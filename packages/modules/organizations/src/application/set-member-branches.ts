import {
  err,
  ok,
  requirePermission,
  type ActorContext,
  type AsyncResult,
  type BranchId,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type MemberDto } from '../contracts/dtos';
import { SetMemberBranchesInputSchema, type SetMemberBranchesInput } from '../contracts/inputs';
import { PERMISSIONS, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toMemberDto } from './dto';
import { loadMember } from './member-access';
import { parseInput } from './validate';

/** Scopes a member to specific branches (`null` = every branch). */
export class SetMemberBranchesUseCase {
  constructor(
    private readonly deps: Pick<
      OrganizationsDeps,
      'organizations' | 'memberships' | 'roles' | 'branches'
    >,
  ) {}

  async execute(input: SetMemberBranchesInput, ctx: ActorContext): AsyncResult<MemberDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const parsed = parseInput(SetMemberBranchesInputSchema, input);
    if (!parsed.ok) return parsed;
    const member = await loadMember(this.deps, ctx, parsed.value.memberId);
    if (!member.ok) return member;
    const version = checkVersion(
      member.value.membership.props.version,
      parsed.value.expectedVersion,
      'member',
    );
    if (!version.ok) return version;
    const branchIds = parsed.value.branchIds as readonly BranchId[] | null;
    for (const branchId of branchIds ?? []) {
      const branch = await this.deps.branches.findById(member.value.organization.id, branchId);
      if (!branch.ok) return branch;
      if (branch.value === null) return err(OrganizationErrors.BranchNotFound({ branchId }));
    }
    member.value.membership.setBranches(branchIds);
    const saved = await this.deps.memberships.save(member.value.membership);
    if (!saved.ok) return saved;
    return ok(toMemberDto(saved.value, member.value.role));
  }
}
