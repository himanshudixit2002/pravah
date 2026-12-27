import 'server-only';
import { hasPermission, ok, type ActorContext } from '@pravah/kernel';
import { type PermissionDto, type RoleDto } from '@pravah/organizations';
import { getMessages, getTranslations } from 'next-intl/server';
import { roleLabelKey } from '@/components/dashboard/roles';
import { combine, requireOrgPermission } from '@/features/company/shared/server';
import { tenantQuery } from '@/server/query';
import { type RoleTemplate } from '../components/role-builder';
import { groupPermissions, type PermissionGroup } from '../permission-groups';

type LabelTable = Readonly<Record<string, Readonly<Record<string, string>> | undefined>>;
type GroupLabels = Readonly<Record<string, string | undefined>>;

/**
 * Permission and area labels come from `dashboard.company.permissions` (nested by the key's two
 * parts) and `dashboard.company.permissionGroups`; a key added by a later module without a
 * translation yet falls back to the catalog's own description.
 */
async function permissionLabels() {
  const messages = await getMessages();
  const permissions: LabelTable = messages.dashboard.company.permissions;
  const groups: GroupLabels = messages.dashboard.company.permissionGroups;
  return {
    label: (permission: PermissionDto) => {
      const [area = '', action = ''] = permission.key.split('.');
      return permissions[area]?.[action] ?? permission.description;
    },
    group: (groupKey: string) => groups[groupKey] ?? groupKey,
  };
}

export interface RoleSummary {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly isSystem: boolean;
  /** `null` for the owner: every permission, including ones added later. */
  readonly permissionLabels: readonly string[] | null;
  readonly memberCount: number;
  readonly version: number;
}

export interface RolesPageData {
  readonly orgSlug: string;
  readonly systemRoles: readonly RoleSummary[];
  readonly customRoles: readonly RoleSummary[];
  readonly canManage: boolean;
}

export interface RoleBuilderData {
  readonly orgSlug: string;
  readonly groups: readonly PermissionGroup[];
  readonly granted: '*' | readonly string[];
  readonly templates: readonly RoleTemplate[];
  readonly role: RoleDto | null;
}

function grantedBy(ctx: ActorContext): '*' | readonly string[] {
  return ctx.permissions === '*' ? '*' : [...ctx.permissions];
}

async function loadCatalog(orgSlug: string) {
  return tenantQuery(orgSlug, async ({ container, ctx }) => {
    const { queries } = container.organizations;
    const [roles, permissions, members] = await Promise.all([
      queries.listRoles.execute(ctx),
      queries.listPermissions.execute(ctx),
      hasPermission(ctx, 'team.view') ? queries.listMembers.execute(ctx) : Promise.resolve(ok([])),
    ]);
    return combine({ roles, permissions, members });
  });
}

/** Built-in roles explained, custom roles with their member counts (`team.view`). */
export async function loadRolesPage(orgSlug: string): Promise<RolesPageData> {
  const actor = await requireOrgPermission(orgSlug, 'team.view');
  const [catalog, labels, tRoles, tDescriptions] = await Promise.all([
    loadCatalog(orgSlug),
    permissionLabels(),
    getTranslations('dashboard.roles'),
    getTranslations('dashboard.company.roles.descriptions'),
  ]);
  const byKey = new Map(catalog.permissions.map((permission) => [permission.key, permission]));
  const counts = new Map<string, number>();
  for (const member of catalog.members) counts.set(member.roleId, (counts.get(member.roleId) ?? 0) + 1);
  const summary = (role: RoleDto): RoleSummary => ({
    id: role.id,
    key: role.key,
    name: role.isSystem ? tRoles(roleLabelKey(role.key)) : role.name,
    description: role.isSystem ? tDescriptions(roleLabelKey(role.key)) : role.description,
    isSystem: role.isSystem,
    permissionLabels: role.permissions.includes('*')
      ? null
      : role.permissions
          .map((key) => byKey.get(key))
          .filter((permission): permission is PermissionDto => permission !== undefined)
          .map((permission) => labels.label(permission))
          .sort((a, b) => a.localeCompare(b)),
    memberCount: counts.get(role.id) ?? 0,
    version: role.version,
  });
  return {
    orgSlug,
    systemRoles: catalog.roles.filter((role) => role.isSystem).map(summary),
    customRoles: catalog.roles.filter((role) => !role.isSystem).map(summary),
    canManage: hasPermission(actor.ctx, 'team.manage'),
  };
}

/**
 * The role builder (`team.manage`): the catalog grouped by area, what the author may grant, the
 * built-in roles to start from and, when editing, the custom role (`null` for a new one).
 */
export async function loadRoleBuilder(
  orgSlug: string,
  roleId: string | null,
): Promise<RoleBuilderData | null> {
  const actor = await requireOrgPermission(orgSlug, 'team.manage');
  const [catalog, labels, tRoles] = await Promise.all([
    loadCatalog(orgSlug),
    permissionLabels(),
    getTranslations('dashboard.roles'),
  ]);
  const role = roleId === null ? null : catalog.roles.find((candidate) => candidate.id === roleId);
  if (role === undefined || role?.isSystem) return null;
  return {
    orgSlug,
    groups: groupPermissions(catalog.permissions, labels.label, labels.group),
    granted: grantedBy(actor.ctx),
    templates: catalog.roles
      .filter((candidate) => candidate.isSystem && candidate.key !== 'owner')
      .map((candidate) => ({
        key: candidate.key,
        name: tRoles(roleLabelKey(candidate.key)),
        permissions: candidate.permissions,
      })),
    role,
  };
}
