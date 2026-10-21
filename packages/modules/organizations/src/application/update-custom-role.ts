import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { type RoleDto } from '../contracts/dtos';
import { UpdateCustomRoleInputSchema, type UpdateCustomRoleInput } from '../contracts/inputs';
import { PERMISSIONS, canGrantPermissions, checkVersion } from './access';
import { type OrganizationsDeps } from './deps';
import { toRoleDto } from './dto';
import { parseInput } from './validate';

/** Renames or re-grants a custom role; system roles are immutable. */
export class UpdateCustomRoleUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'roles' | 'permissions'>) {}

  async execute(input: UpdateCustomRoleInput, ctx: ActorContext): AsyncResult<RoleDto> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateCustomRoleInputSchema, input);
    if (!parsed.ok) return parsed;
    const { roleId, expectedVersion, ...patch } = parsed.value;
    const found = await this.deps.roles.findById(roleId);
    if (!found.ok) return found;
    const role = found.value;
    if (
      role === null ||
      (role.props.organizationId !== null && role.props.organizationId !== orgId.value)
    ) {
      return err(OrganizationErrors.RoleNotFound({ roleId }));
    }
    if (role.isSystem) return err(OrganizationErrors.SystemRoleImmutable({ key: role.key }));
    const version = checkVersion(role.props.version, expectedVersion, 'role');
    if (!version.ok) return version;
    const catalog = await this.deps.permissions.keys();
    if (!catalog.ok) return catalog;
    const updated = role.update(patch, catalog.value);
    if (!updated.ok) return updated;
    const grantable = canGrantPermissions(ctx, role.props.permissions);
    if (!grantable.ok) return grantable;
    const saved = await this.deps.roles.save(role);
    if (!saved.ok) return saved;
    return ok(toRoleDto(saved.value));
  }
}
