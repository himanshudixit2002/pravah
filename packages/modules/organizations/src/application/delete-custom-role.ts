import {
  err,
  ok,
  requireOrganization,
  requirePermission,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { OrganizationErrors } from '../domain/errors';
import { DeleteCustomRoleInputSchema, type DeleteCustomRoleInput } from '../contracts/inputs';
import { PERMISSIONS } from './access';
import { type OrganizationsDeps } from './deps';
import { parseInput } from './validate';

/** Deletes a custom role nobody holds; members and pending invites must be reassigned first. */
export class DeleteCustomRoleUseCase {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'roles'>) {}

  async execute(input: DeleteCustomRoleInput, ctx: ActorContext): AsyncResult<void> {
    const allowed = requirePermission(ctx, PERMISSIONS.teamManage);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DeleteCustomRoleInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.roles.findById(parsed.value.roleId);
    if (!found.ok) return found;
    const role = found.value;
    if (role?.props.organizationId !== orgId.value) {
      return err(OrganizationErrors.RoleNotFound({ roleId: parsed.value.roleId }));
    }
    if (role.isSystem) return err(OrganizationErrors.SystemRoleImmutable({ key: role.key }));
    const deleted = await this.deps.roles.delete(orgId.value, role.id);
    if (!deleted.ok) return deleted;
    return ok();
  }
}
