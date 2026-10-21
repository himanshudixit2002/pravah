import {
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { Role } from '../domain/role';
import { type RoleDto } from '../contracts/dtos';
import { CreateCustomRoleInputSchema, type CreateCustomRoleInput } from '../contracts/inputs';
import { PERMISSIONS, canGrantPermissions } from './access';
import { type OrganizationsDeps } from './deps';
import { toRoleDto } from './dto';
import { parseInput } from './validate';

/** Creates an organization-specific role from catalog permissions the author already holds. */
export class CreateCustomRoleUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'roles' | 'permissions' | 'ids'>) {}

  async execute(input: CreateCustomRoleInput, ctx: ActorContext): AsyncResult<RoleDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateCustomRoleInputSchema, input);
    if (!parsed.ok) return parsed;
    const catalog = await this.deps.permissions.keys();
    if (!catalog.ok) return catalog;
    const role = Role.createCustom(
      {
        id: this.deps.ids.next(),
        organizationId: orgId.value,
        now: ctx.clock.now(),
        ...parsed.value,
      },
      catalog.value,
    );
    if (!role.ok) return role;
    const grantable = canGrantPermissions(ctx, role.value.props.permissions);
    if (!grantable.ok) return grantable;
    const created = await this.deps.roles.create(role.value);
    if (!created.ok) return created;
    return ok(toRoleDto(created.value));
  }
}
