import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type InventorySettingsRepository } from '../../domain/ports';
import { defaultSettings, type InventorySettings } from '../../domain/settings';
import { rebaseline } from '../../domain/valuation';
import { type InMemoryInventoryDatabase } from './database';

export class InMemorySettingsRepository implements InventorySettingsRepository {
  constructor(private readonly db: InMemoryInventoryDatabase) {}

  get(organizationId: OrganizationId): AsyncResult<InventorySettings> {
    return Promise.resolve(
      ok(this.db.settings.get(organizationId) ?? defaultSettings(organizationId)),
    );
  }

  save(settings: InventorySettings, expectedVersion: number): AsyncResult<InventorySettings> {
    const current =
      this.db.settings.get(settings.organizationId) ?? defaultSettings(settings.organizationId);
    if (current.version !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'inventory_settings',
            expected: expectedVersion,
            actual: current.version,
          }),
        ),
      );
    }
    if (current.valuationMethod !== settings.valuationMethod) {
      const now = this.db.clock.now();
      for (const [key, position] of this.db.positions) {
        if (position.organizationId !== settings.organizationId) continue;
        this.db.layerSequence += 1;
        this.db.positions.set(key, {
          ...position,
          valuation: rebaseline(position.valuation, settings.valuationMethod, {
            id: this.db.ids.next<'CostLayerId'>(),
            receivedAt: now,
            sequence: this.db.layerSequence,
            movementId: null,
          }),
        });
      }
    }
    const saved: InventorySettings = { ...settings, version: current.version + 1 };
    this.db.settings.set(settings.organizationId, saved);
    return Promise.resolve(ok(saved));
  }
}
