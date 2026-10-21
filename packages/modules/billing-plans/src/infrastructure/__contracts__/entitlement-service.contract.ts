import { type EntitlementService, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';

export interface EntitlementServiceFixture {
  readonly service: EntitlementService;
  /** An organization on Growth with 4 staff. */
  readonly growthOrganization: OrganizationId;
  /** An organization without a subscription (free fallback). */
  readonly fallbackOrganization: OrganizationId;
}

export const entitlementServiceContract: ContractSuite<EntitlementServiceFixture> = (factory) => {
  it('answers features and limits from the effective plan', async () => {
    const { service, growthOrganization, fallbackOrganization } = await factory();
    expect(await service.can(growthOrganization, 'pos')).toBe(true);
    expect(await service.can(growthOrganization, 'api_access')).toBe(false);
    expect(await service.limit(growthOrganization, 'staff')).toMatchObject({
      key: 'staff',
      limit: 10,
      used: 4,
      remaining: 6,
    });
    expect(await service.limit(growthOrganization, 'products')).toMatchObject({
      limit: null,
      remaining: null,
    });
    expect(await service.can(fallbackOrganization, 'pos')).toBe(false);
    expect(await service.can(fallbackOrganization, 'coupons')).toBe(true);
    expect(await service.limit(fallbackOrganization, 'products')).toMatchObject({
      limit: 50,
      used: 0,
      remaining: 50,
    });
  });
};
