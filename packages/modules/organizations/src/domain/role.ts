import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { OrganizationErrors } from './errors';
import { PERMISSION_KEY_PATTERN, ROLE_KEY_PATTERN, invalid, requireLength } from './validation';

/** Built-in roles seeded by the foundation migration; `organization_id` is null for them. */
export const SYSTEM_ROLE_KEYS = [
  'owner',
  'admin',
  'manager',
  'accountant',
  'cashier',
  'inventory',
  'marketing',
  'viewer',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];
export const OWNER_ROLE_KEY: SystemRoleKey = 'owner';
/** Only the owner role carries the wildcard; custom roles must list explicit keys. */
export const WILDCARD_PERMISSION = '*';
export const MAX_ROLE_PERMISSIONS = 200;

export function isSystemRoleKey(key: string): key is SystemRoleKey {
  return (SYSTEM_ROLE_KEYS as readonly string[]).includes(key);
}

export interface PermissionDefinition {
  readonly key: string;
  readonly groupKey: string;
  readonly description: string;
}

export interface RoleProps {
  readonly id: string;
  /** `null` for system roles. */
  readonly organizationId: OrganizationId | null;
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly isSystem: boolean;
  readonly permissions: readonly string[];
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewCustomRole {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly key: string;
  readonly name: string;
  readonly description?: string | null | undefined;
  readonly permissions: readonly string[];
  readonly now: Date;
}

export interface CustomRolePatch {
  readonly name?: string | undefined;
  readonly description?: string | null | undefined;
  readonly permissions?: readonly string[] | undefined;
}

/**
 * Checks permission keys against the catalog: well-formed, known, no wildcard, deduplicated and
 * sorted so two roles with the same grants compare equal.
 */
export function validatePermissionKeys(
  keys: readonly string[],
  catalog: ReadonlySet<string>,
): Result<string[], DomainError> {
  const unique = [...new Set(keys.map((k) => k.trim()))];
  if (unique.length === 0) return err(invalid('permissions', 'grant at least one permission'));
  if (unique.length > MAX_ROLE_PERMISSIONS) {
    return err(invalid('permissions', `at most ${MAX_ROLE_PERMISSIONS} permissions`));
  }
  for (const key of unique) {
    if (!PERMISSION_KEY_PATTERN.test(key) || !catalog.has(key)) {
      return err(OrganizationErrors.UnknownPermission({ permission: key }));
    }
  }
  return ok(unique.sort());
}

/** A named set of permissions. System roles are immutable; custom roles belong to one organization. */
export class Role {
  private constructor(private state: RoleProps) {}

  static createCustom(
    input: NewCustomRole,
    catalog: ReadonlySet<string>,
  ): Result<Role, DomainError> {
    const key = input.key.trim().toLowerCase();
    if (!ROLE_KEY_PATTERN.test(key)) {
      return err(invalid('key', 'use 2-40 lowercase letters, digits or underscores'));
    }
    if (isSystemRoleKey(key)) return err(OrganizationErrors.RoleKeyTaken({ key }));
    const name = requireLength('name', input.name, 2, 60);
    if (!name.ok) return name;
    const permissions = validatePermissionKeys(input.permissions, catalog);
    if (!permissions.ok) return permissions;
    return ok(
      new Role({
        id: input.id,
        organizationId: input.organizationId,
        key,
        name: name.value,
        description: input.description ?? null,
        isSystem: false,
        permissions: permissions.value,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      }),
    );
  }

  static rehydrate(props: RoleProps): Role {
    return new Role(props);
  }

  get props(): RoleProps {
    return this.state;
  }

  get id(): string {
    return this.state.id;
  }

  get key(): string {
    return this.state.key;
  }

  get isSystem(): boolean {
    return this.state.isSystem;
  }

  get isOwner(): boolean {
    return this.state.isSystem && this.state.key === OWNER_ROLE_KEY;
  }

  /** `'*'` for the owner role, otherwise the explicit set; the shape `ActorContext` expects. */
  get permissionSet(): ReadonlySet<string> | '*' {
    return this.state.permissions.includes(WILDCARD_PERMISSION)
      ? '*'
      : new Set(this.state.permissions);
  }

  grants(permission: string): boolean {
    const set = this.permissionSet;
    return set === '*' || set.has(permission);
  }

  /** Can this role be assigned to a member of `organizationId`? System roles are shared. */
  isAssignableTo(organizationId: OrganizationId): boolean {
    return this.state.organizationId === null || this.state.organizationId === organizationId;
  }

  update(patch: CustomRolePatch, catalog: ReadonlySet<string>): Result<void, DomainError> {
    if (this.state.isSystem) return err(OrganizationErrors.SystemRoleImmutable({ key: this.key }));
    const name =
      patch.name === undefined ? ok(this.state.name) : requireLength('name', patch.name, 2, 60);
    if (!name.ok) return name;
    const permissions =
      patch.permissions === undefined
        ? ok([...this.state.permissions])
        : validatePermissionKeys(patch.permissions, catalog);
    if (!permissions.ok) return permissions;
    this.state = {
      ...this.state,
      name: name.value,
      permissions: permissions.value,
      description: patch.description === undefined ? this.state.description : patch.description,
    };
    return ok();
  }
}
