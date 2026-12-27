import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type OrderSettingsRepository } from '../../domain/ports';
import { type OrderSettings } from '../../domain/settings';
import { FUNCTIONS, call, type OrdersClientLike } from './client';
import { settingsJson, toSettings } from './mapping';
import { SettingsRow } from './rows';

/** `order_settings` through `orders_get_settings` (defaults at version 0) and `orders_save_settings`. */
export class SupabaseOrderSettingsRepository implements OrderSettingsRepository {
  constructor(private readonly client: OrdersClientLike) {}

  async get(organizationId: OrganizationId): AsyncResult<OrderSettings> {
    const row = await call(
      this.client,
      FUNCTIONS.getSettings,
      { p_org: organizationId },
      SettingsRow,
    );
    return row.ok ? ok(toSettings(row.value)) : row;
  }

  async save(settings: OrderSettings, expectedVersion: number): AsyncResult<OrderSettings> {
    const row = await call(
      this.client,
      FUNCTIONS.saveSettings,
      {
        p_org: settings.organizationId,
        p_settings: settingsJson(settings),
        p_expected_version: expectedVersion,
      },
      SettingsRow,
    );
    return row.ok ? ok(toSettings(row.value)) : row;
  }
}
