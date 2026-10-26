import { type ContractSuite } from '@pravah/testing';
import { Money, type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type FixedAsset } from '../../domain/fixed-asset';
import { type PeriodId } from '../../domain/ids';
import { type Journal } from '../../domain/journal';
import { type FixedAssetRepository, type PostJournalOptions } from '../../domain/ports';

export interface PreparedPosting {
  readonly journal: Journal;
  readonly posting: PostJournalOptions;
}

export interface FixedAssetRepositoryFixture {
  readonly assets: FixedAssetRepository;
  readonly organizationId: OrganizationId;
  /** A laptop: cost ₹60,000, salvage ₹0, SLM over 5 years from 2026-04-01 unless patched. */
  newAsset(patch?: Partial<FixedAsset>): FixedAsset;
  /** Dr asset / Cr bank on the purchase date. */
  acquisition(asset: FixedAsset): Promise<PreparedPosting>;
  /** Dr depreciation / Cr accumulated for the month starting `periodStart`. */
  depreciation(
    asset: FixedAsset,
    periodStart: string,
    amount: Money,
  ): Promise<PreparedPosting & { readonly periodId: PeriodId }>;
  /** The disposal journal of `disposeAsset(asset)` on `date` for zero proceeds. */
  disposal(
    asset: FixedAsset,
    date: string,
  ): Promise<PreparedPosting & { readonly asset: FixedAsset }>;
}

export const fixedAssetRepositoryContract: ContractSuite<FixedAssetRepositoryFixture> = (
  factory,
) => {
  it('registers an asset with its acquisition journal and lists by status', async () => {
    const f = await factory();
    const asset = f.newAsset();
    const { journal, posting } = await f.acquisition(asset);
    const created = await f.assets.create({ asset, acquisitionJournal: journal, posting });
    expect(created.ok && created.value).toMatchObject({
      id: asset.id,
      status: 'active',
      method: 'slm',
    });
    const found = await f.assets.findById(f.organizationId, asset.id);
    expect(found.ok && found.value?.cost.amount).toBe(6_000_000n);
    const active = await f.assets.list(f.organizationId, { status: 'active' });
    expect(active.ok && active.value.map((a) => a.id)).toEqual([asset.id]);
    const disposed = await f.assets.list(f.organizationId, { status: 'disposed' });
    expect(disposed.ok && disposed.value).toEqual([]);
    const plain = await f.assets.create({
      asset: f.newAsset({ name: 'Desk' }),
      acquisitionJournal: null,
      posting: null,
    });
    expect(plain.ok && plain.value.name).toBe('Desk');
  });

  it('records depreciation once per period and never beyond cost less salvage', async () => {
    const f = await factory();
    const asset = f.newAsset({
      cost: Money.fromMajor(1_200, 'INR'),
      salvage: Money.fromMajor(200, 'INR'),
    });
    expect((await f.assets.create({ asset, acquisitionJournal: null, posting: null })).ok).toBe(
      true,
    );
    const april = await f.depreciation(asset, '2026-04-01', Money.fromMajor(600, 'INR'));
    const recorded = await f.assets.recordDepreciation({
      asset,
      amount: Money.fromMajor(600, 'INR'),
      ...april,
    });
    expect(recorded.ok && recorded.value.entry).toMatchObject({
      periodStart: '2026-04-01',
      periodId: april.periodId,
    });
    expect(recorded.ok && recorded.value.journal.status).toBe('posted');
    expect(recorded.ok && recorded.value.journal.totalDebit().amount).toBe(60_000n);
    const again = await f.depreciation(asset, '2026-04-01', Money.fromMajor(1, 'INR'));
    const twice = await f.assets.recordDepreciation({
      asset,
      amount: Money.fromMajor(1, 'INR'),
      ...again,
    });
    expect(!twice.ok && twice.error.code).toBe('ACCT_DEPRECIATION_ALREADY_RUN');
    const may = await f.depreciation(asset, '2026-05-01', Money.fromMajor(500, 'INR'));
    const beyond = await f.assets.recordDepreciation({
      asset,
      amount: Money.fromMajor(500, 'INR'),
      ...may,
    });
    expect(!beyond.ok && beyond.error.code).toBe('ACCT_FIXED_ASSET_INVALID');
    const entries = await f.assets.listDepreciationEntries(f.organizationId, asset.id);
    expect(entries.ok && entries.value.map((e) => e.amount.amount)).toEqual([60_000n]);
  });

  it('disposes once, optimistic on the version, and refuses depreciation afterwards', async () => {
    const f = await factory();
    const asset = f.newAsset();
    expect((await f.assets.create({ asset, acquisitionJournal: null, posting: null })).ok).toBe(
      true,
    );
    const prepared = await f.disposal(asset, '2026-09-30');
    const done = await f.assets.dispose(prepared);
    expect(done.ok && done.value.asset).toMatchObject({
      status: 'disposed',
      disposedAt: '2026-09-30',
    });
    expect(done.ok && done.value.journal.status).toBe('posted');
    const again = await f.assets.dispose(await f.disposal(asset, '2026-10-31'));
    expect(!again.ok && again.error.code).toBe('ACCT_FIXED_ASSET_DISPOSED');
    const late = await f.depreciation(asset, '2026-10-01', Money.fromMajor(1, 'INR'));
    const refused = await f.assets.recordDepreciation({
      asset,
      amount: Money.fromMajor(1, 'INR'),
      ...late,
    });
    expect(!refused.ok && refused.error.code).toBe('ACCT_FIXED_ASSET_DISPOSED');
  });
};
