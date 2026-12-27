'use client';

import type { RoleDto } from '@pravah/organizations';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { createCustomRole, updateCustomRole } from '../actions';
import type { PermissionGroup } from '../permission-groups';
import { RoleBuilder, type RoleTemplate } from './role-builder';

/**
 * The role builder wired to its Server Actions: creates a role, or updates the one being edited
 * with its version, then returns to the roles page.
 */
export function RoleBuilderScreen({
  orgSlug,
  rolesPath,
  groups,
  granted,
  templates,
  role,
}: {
  readonly orgSlug: string;
  readonly rolesPath: string;
  readonly groups: readonly PermissionGroup[];
  readonly granted: '*' | readonly string[];
  readonly templates: readonly RoleTemplate[];
  readonly role: RoleDto | null;
}) {
  const router = useRouter();
  const back = () => router.push(rolesPath as Route);
  return (
    <RoleBuilder
      groups={groups}
      granted={granted}
      templates={role ? [] : templates}
      {...(role
        ? {
            initial: {
              key: role.key,
              name: role.name,
              description: role.description,
              permissions: role.permissions,
            },
          }
        : {})}
      onSubmit={(values) =>
        role
          ? updateCustomRole({
              orgSlug,
              input: {
                roleId: role.id,
                expectedVersion: role.version,
                name: values.name,
                description: values.description,
                permissions: [...values.permissions],
              },
            })
          : createCustomRole({
              orgSlug,
              input: {
                key: values.key,
                name: values.name,
                description: values.description,
                permissions: [...values.permissions],
              },
            })
      }
      onSaved={back}
      onCancel={back}
    />
  );
}
