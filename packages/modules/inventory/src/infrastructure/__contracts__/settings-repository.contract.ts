import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type InventorySettingsRepository } from '../../domain/ports';

export interface SettingsRepositoryFixture {
  readonly settings: InventorySettingsRepository;
  readonly organizationId: OrganizationId;
}

/** Defaults until saved, optimistic concurrency on `version` (0 before the first save). */
export function settingsRepositoryContract(
  factory: () => SettingsRepositoryFixture | Promise<SettingsRepositoryFixture>,
): void {
  it('starts from the defaults and saves under optimistic concurrency', async () => {
    const f = await factory();
    const initial = await f.settings.get(f.organizationId);
    expect(initial.ok && initial.value).toMatchObject({
      valuationMethod: 'weighted_average',
      allowNegativeStock: true,
      version: 0,
    });
    if (!initial.ok) return;
    const saved = await f.settings.save({ ...initial.value, valuationMethod: 'fifo' }, 0);
    expect(saved.ok && saved.value).toMatchObject({ valuationMethod: 'fifo', version: 1 });
    const stale = await f.settings.save({ ...initial.value, allowNegativeStock: false }, 0);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
  });
}
