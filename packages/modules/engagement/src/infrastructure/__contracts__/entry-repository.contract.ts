import { asId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type CampaignId } from '../../domain/ids';
import { type DrawEntryRepository } from '../../domain/ports';

export interface DrawEntryRepositoryFixture {
  readonly entries: DrawEntryRepository;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly campaignId: CampaignId;
  readonly now: Date;
}

export const drawEntryRepositoryContract: ContractSuite<DrawEntryRepositoryFixture> = (factory) => {
  it('adds grant entries once per source and pools them when no open draw is named', async () => {
    const f = await factory();
    const grant = {
      id: asId<'DrawEntryId'>('10000000-0000-4000-8000-000000000201'),
      organizationId: f.organizationId,
      campaignId: f.campaignId,
      requestedDrawId: asId<'DrawId'>('d0000000-0000-4000-8000-0000000000ff'),
      customerId: f.customerId,
      weight: 3,
      sourceRef: 'contract-grant-1',
      sourceInvoiceId: asId<'InvoiceId'>('50000000-0000-4000-8000-000000000201'),
      now: f.now,
    };
    const first = await f.entries.addFromGrant(grant);
    expect(first.ok && [first.value.drawId, first.value.weight, first.value.status]).toEqual([
      null,
      3,
      'eligible',
    ]);
    const again = await f.entries.addFromGrant({
      ...grant,
      id: asId('10000000-0000-4000-8000-000000000202'),
      weight: 9,
    });
    expect(again.ok && [again.value.id, again.value.weight]).toEqual([grant.id, 3]);
  });

  it('marks the entries of a voided invoice ineligible', async () => {
    const f = await factory();
    await f.entries.addFromGrant({
      id: asId('10000000-0000-4000-8000-000000000203'),
      organizationId: f.organizationId,
      campaignId: f.campaignId,
      requestedDrawId: null,
      customerId: f.customerId,
      weight: 1,
      sourceRef: 'contract-grant-2',
      sourceInvoiceId: asId('50000000-0000-4000-8000-000000000203'),
      now: f.now,
    });
    const marked = await f.entries.markInvoiceVoided(
      f.organizationId,
      asId('50000000-0000-4000-8000-000000000203'),
    );
    expect(marked).toEqual({ ok: true, value: 1 });
    const again = await f.entries.markInvoiceVoided(
      f.organizationId,
      asId('50000000-0000-4000-8000-000000000203'),
    );
    expect(again).toEqual({ ok: true, value: 0 });
  });
};
