import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type OrderSettingsRepository } from '../../domain/ports';
import { defaultOrderSettings, type OrderSettings } from '../../domain/settings';
import { type InMemoryOrdersStore } from './store';

/** `order_settings` in memory: defaults (version 0) until the first save, then optimistic. */
export class InMemoryOrderSettingsRepository implements OrderSettingsRepository {
  constructor(private readonly store: InMemoryOrdersStore) {}

  get(organizationId: OrganizationId): AsyncResult<OrderSettings> {
    return Promise.resolve(
      ok(this.store.settings.get(organizationId) ?? defaultOrderSettings(organizationId)),
    );
  }

  save(settings: OrderSettings, expectedVersion: number): AsyncResult<OrderSettings> {
    const current = this.store.settings.get(settings.organizationId)?.version ?? 0;
    if (current !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'order_settings',
            expected: expectedVersion,
            actual: current,
          }),
        ),
      );
    }
    const saved = { ...settings, version: current + 1 };
    this.store.settings.set(settings.organizationId, saved);
    return Promise.resolve(ok(saved));
  }
}
