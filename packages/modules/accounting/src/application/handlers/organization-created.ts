import { defineHandler, type EventHandler } from '@pravah/events';
import { asId, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { templateKeyForBusinessType } from '../../domain/chart-templates';
import { type AccountingDeps } from '../deps';
import { initializeChart } from '../initialize-chart';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'ids'>;

/**
 * A new business gets its chart of accounts from the template matching its business type, on
 * every plan. Idempotent: a redelivered event finds every code present and creates nothing.
 */
export function organizationCreatedHandler(deps: Deps): EventHandler<'OrganizationCreated'> {
  return defineHandler({
    name: 'accounting.onOrganizationCreated',
    event: 'OrganizationCreated',
    async handle(event): AsyncResult<void> {
      const organizationId = asId<'OrganizationId'>(event.payload.organizationId) as OrganizationId;
      const settings = await deps.settings.get(organizationId);
      if (!settings.ok) return settings;
      // Settings know the business type; the first category key is the fallback hint.
      const key = templateKeyForBusinessType(
        settings.value.businessType || event.payload.categoryKeys[0],
      );
      const result = await initializeChart(deps, organizationId, key);
      return result.ok ? ok() : result;
    },
  });
}
