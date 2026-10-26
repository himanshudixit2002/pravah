import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { z } from 'zod';
import { type InventorySettingsRepository } from '../../domain/ports';
import { type InventorySettings } from '../../domain/settings';
import { VALUATION_METHODS } from '../../domain/types';
import { call, type InventoryClientLike } from './client';
import { Uuid, ids } from './results';

const SettingsJson = z.object({
  organizationId: Uuid,
  valuationMethod: z.enum(VALUATION_METHODS),
  allowNegativeStock: z.boolean(),
  expiryAlertDays: z.number().int(),
  version: z.number().int().min(0),
});

const toSettings = (s: z.output<typeof SettingsJson>): InventorySettings => ({
  ...s,
  organizationId: ids.org(s.organizationId),
});

export class SupabaseSettingsRepository implements InventorySettingsRepository {
  constructor(private readonly client: InventoryClientLike) {}

  async get(organizationId: OrganizationId): AsyncResult<InventorySettings> {
    const result = await call(
      this.client,
      'inventory_get_settings',
      { p_org: organizationId },
      SettingsJson,
    );
    return result.ok ? ok(toSettings(result.value)) : result;
  }

  async save(settings: InventorySettings, expectedVersion: number): AsyncResult<InventorySettings> {
    const result = await call(
      this.client,
      'inventory_update_settings',
      {
        p_org: settings.organizationId,
        p_valuation_method: settings.valuationMethod,
        p_allow_negative_stock: settings.allowNegativeStock,
        p_expiry_alert_days: settings.expiryAlertDays,
        p_expected_version: expectedVersion,
      },
      SettingsJson,
    );
    return result.ok ? ok(toSettings(result.value)) : result;
  }
}
