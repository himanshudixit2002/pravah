import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type SettingsRepository } from '../../domain/ports';
import { defaultSections } from '../../domain/settings';

export interface SettingsRepositoryFixture {
  readonly settings: SettingsRepository;
  /** Created through the create flow: has a settings row at version 1. */
  readonly organizationId: OrganizationId;
  /** Exists but has no settings row yet (legacy creation path). */
  readonly organizationWithoutSettings: OrganizationId;
}

export const settingsRepositoryContract: ContractSuite<SettingsRepositoryFixture> = (factory) => {
  it('reads the seeded settings and updates one section under optimistic concurrency', async () => {
    const f = await factory();
    const current = await f.settings.get(f.organizationId);
    expect(current.ok && current.value?.version).toBe(1);
    expect(current.ok && current.value?.section('documentSeries').invoice.prefix).toBe('INV');
    const fiscal = await f.settings.updateSection(
      f.organizationId,
      'fiscal',
      { startMonth: 1 },
      1,
      defaultSections(),
    );
    expect(fiscal.ok && fiscal.value.version).toBe(2);
    expect(fiscal.ok && fiscal.value.section('fiscal').startMonth).toBe(1);
    const stale = await f.settings.updateSection(
      f.organizationId,
      'fiscal',
      { startMonth: 4 },
      1,
      defaultSections(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });

  it('seeds defaults for organizations without a settings row (expected version 0)', async () => {
    const f = await factory();
    expect(await f.settings.get(f.organizationWithoutSettings)).toEqual({ ok: true, value: null });
    const conflict = await f.settings.updateSection(
      f.organizationWithoutSettings,
      'fiscal',
      { startMonth: 7 },
      3,
      defaultSections(),
    );
    expect(!conflict.ok && conflict.error.code).toBe('CONFLICT');
    const seeded = await f.settings.updateSection(
      f.organizationWithoutSettings,
      'fiscal',
      { startMonth: 7 },
      0,
      defaultSections(),
    );
    expect(seeded.ok && seeded.value.version).toBe(1);
    expect(seeded.ok && seeded.value.section('fiscal').startMonth).toBe(7);
    expect(seeded.ok && seeded.value.section('documentSeries').journal.prefix).toBe('JV');
  });

  it('records when sample data was loaded', async () => {
    const f = await factory();
    const at = new Date('2026-05-01T00:00:00.000Z');
    const marked = await f.settings.markSampleDataLoaded(f.organizationId, at, defaultSections());
    expect(marked.ok && marked.value.sampleDataLoaded).toBe(true);
    expect(marked.ok && marked.value.props.sampleDataLoadedAt?.toISOString()).toBe(
      at.toISOString(),
    );
  });
};
