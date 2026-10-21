import {
  ok,
  requireActor,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PermissionDto, type RoleDto } from '../../contracts/dtos';
import { type OrganizationsDeps } from '../deps';
import { toPermissionDto, toRoleDto } from '../dto';

/** System roles plus the organization's custom roles. */
export class ListRolesQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'roles'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly RoleDto[]> {
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const list = await this.deps.roles.list(orgId.value);
    return list.ok ? ok(list.value.map(toRoleDto)) : list;
  }
}

/** The permission catalog, for the custom-role editor. */
export class ListPermissionsQuery {
  constructor(private readonly deps: Pick<OrganizationsDeps, 'permissions'>) {}

  async execute(ctx: ActorContext): AsyncResult<readonly PermissionDto[]> {
    const actor = requireActor(ctx);
    if (!actor.ok) return actor;
    const list = await this.deps.permissions.list();
    return list.ok ? ok(list.value.map(toPermissionDto)) : list;
  }
}
