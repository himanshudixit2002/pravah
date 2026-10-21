import { type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type UsageCounterSource } from '../../domain/ports';

export interface UsageCounterSourceFixture {
  readonly source: UsageCounterSource;
  /** An organization with 2 staff and 1 location and nothing else. */
  readonly organizationId: OrganizationId;
}

export const usageCounterSourceContract: ContractSuite<UsageCounterSourceFixture> = (factory) => {
  it('counts every limit key, or only the requested ones', async () => {
    const { source, organizationId } = await factory();
    const all = await source.counts(organizationId);
    expect(all.ok && all.value).toEqual({
      locations: 1,
      staff: 2,
      products: 0,
      invoices_per_month: 0,
      active_campaigns: 0,
    });
    const some = await source.counts(organizationId, ['staff']);
    expect(some.ok && some.value).toEqual({ staff: 2 });
  });
};
