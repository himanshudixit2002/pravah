# ADR-0008: Tenancy and identity model

Status: Accepted · Date: 2026-10-21

## Decision

- An `auth.users` row is a person. A person may own or work in many organizations (`organization_members`) and may also be a customer of any organization (`customers` rows linked by verified phone or email, see customers LLD). Business membership and customer identity are separate relations on the same user.
- Roles are data: system roles (`organization_id null`) seeded in the foundation migration, custom roles per organization with a permission array drawn from the `permissions` catalog. Branch scoping is a `branch_ids` array on the membership.
- The organization switcher reads `app.member_organization_ids()`.
- Platform admins are rows in `platform_admins`.

## Consequences

- Adding a permission is one insert in the module that owns it; roles are editable by owners in the UI.
