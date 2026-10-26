import { CommonErrors, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type AccountingSettingsRepository } from '../../domain/ports';
import {
  validatePolicy,
  withPolicy,
  type AccountingPolicy,
  type AccountingSettings,
} from '../../domain/settings';
import { type InMemoryAccountingDatabase } from './database';

/**
 * Settings per organisation. Tests call `set` to stand in for the organisation row (calendar,
 * currency, business type); `savePolicy` is the optimistic write `UpdateAccountingPolicy` uses.
 */
export class InMemoryAccountingSettingsRepository implements AccountingSettingsRepository {
  constructor(private readonly db: InMemoryAccountingDatabase) {}

  get(organizationId: OrganizationId): AsyncResult<AccountingSettings> {
    return Promise.resolve(ok(this.db.settingsOf(organizationId)));
  }

  savePolicy(
    organizationId: OrganizationId,
    policy: AccountingPolicy,
    expectedVersion: number,
  ): AsyncResult<AccountingSettings> {
    const current = this.db.settingsOf(organizationId);
    if (current.policyVersion !== expectedVersion)
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'accounting_settings',
            actual: current.policyVersion,
            expected: expectedVersion,
          }),
        ),
      );
    const valid = validatePolicy(policy, current.currency);
    if (!valid.ok) return Promise.resolve(valid);
    const saved = withPolicy(current, valid.value, current.policyVersion + 1);
    this.db.settings.set(organizationId, saved);
    return Promise.resolve(ok(saved));
  }

  set(organizationId: OrganizationId, settings: Partial<AccountingSettings>): void {
    this.db.settings.set(organizationId, { ...this.db.settingsOf(organizationId), ...settings });
  }
}
