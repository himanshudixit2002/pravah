import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME,
  OrganizationErrors,
  Slug,
  createInMemoryOrganizations,
  createOrganizationsTestKit,
} from './index';

describe('organizations module', () => {
  it('exposes its name and the factories', async () => {
    expect(MODULE_NAME).toBe('organizations');
    expect(Slug.isValid('chai-point')).toBe(true);
    expect(OrganizationErrors.SlugTaken.code).toBe('ORG_SLUG_TAKEN');
    const plain = createInMemoryOrganizations();
    expect(Object.keys(plain.module.useCases)).toHaveLength(24);
    expect(Object.keys(plain.module.queries)).toHaveLength(12);
    expect(plain.module.handlers).toHaveLength(3);
    const kit = createOrganizationsTestKit();
    const org = await kit.seedOrganization();
    const resolved = await plain.module.resolveMembership(org.ownerUserId, org.organizationId);
    expect(resolved).toEqual({ ok: true, value: null });
    const own = await kit.module.resolveMembership(org.ownerUserId, org.organizationId);
    expect(own.ok && own.value?.roleKey).toBe('owner');
  });
});
