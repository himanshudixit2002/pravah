import 'server-only';
import { type AccountingModule } from '@pravah/accounting';
import { asId, hasPermission, type AsyncResult, type FeatureKey } from '@pravah/kernel';
import { cache } from 'react';
import { requireOrgActor, type OrgActor } from '@/server/actor';
import { getContainer, type Container } from '@/server/container';
import { tenantQuery, type TenantScope } from '@/server/query';
import { todayIn, type IsoDate } from '../shared/dates';
import { getAccounting } from './accounting';

/** Plan features the finance screens gate on (ADR-0080 for the accounting tiers). */
export const FINANCE_FEATURES = [
  'accounting.basic',
  'accounting.full',
  'accounting.advanced',
  'multi_branch_consolidation',
] as const satisfies readonly FeatureKey[];
export type FinanceFeature = (typeof FINANCE_FEATURES)[number];

/** Permissions the finance screens show or hide actions by (RLS and the use cases check again). */
export const FINANCE_PERMISSIONS = {
  view: 'ledger.view',
  post: 'ledger.post',
  lockPeriod: 'period.lock',
  reconcile: 'bank.reconcile',
  reportView: 'report.view',
  reportExport: 'report.export',
  customerView: 'customer.view',
} as const;
export type FinancePermission = keyof typeof FINANCE_PERMISSIONS;

export interface FinanceContext {
  readonly orgSlug: string;
  readonly actor: OrgActor;
  readonly container: Container;
  readonly accounting: AccountingModule;
  /** Today in the organization's time zone. */
  readonly today: IsoDate;
  readonly timeZone: string;
  readonly currency: string;
  readonly fiscalYearStartMonth: number;
  readonly features: Readonly<Record<FinanceFeature, boolean>>;
  readonly can: Readonly<Record<FinancePermission, boolean>>;
}

/**
 * Everything a finance page needs about who is looking, loaded once per request and slug: the
 * member (404 for non-members), the accounting module, the plan features and the permissions.
 */
export const loadFinanceContext = cache(async (orgSlug: string): Promise<FinanceContext> => {
  const [actor, container, accounting] = await Promise.all([
    requireOrgActor(orgSlug),
    getContainer(),
    getAccounting(),
  ]);
  const organizationId = asId<'OrganizationId'>(actor.organization.id);
  const entitled = await Promise.all(
    FINANCE_FEATURES.map(
      async (feature) =>
        [feature, await container.billing.entitlements.can(organizationId, feature)] as const,
    ),
  );
  const can = Object.fromEntries(
    Object.entries(FINANCE_PERMISSIONS).map(([key, permission]) => [
      key,
      hasPermission(actor.ctx, permission),
    ]),
  ) as Record<FinancePermission, boolean>;
  const timeZone = actor.organization.timezone;
  return {
    orgSlug,
    actor,
    container,
    accounting,
    today: todayIn(container.platform.clock.now(), timeZone),
    timeZone,
    currency: actor.organization.currency,
    fiscalYearStartMonth: actor.organization.fiscalYearStartMonth,
    features: Object.fromEntries(entitled) as Record<FinanceFeature, boolean>,
    can,
  };
});

export interface FinanceScope extends TenantScope {
  readonly accounting: AccountingModule;
}

/**
 * `tenantQuery` with the accounting module: a read for an active member, where "not found" and
 * "not allowed" render as 404 and anything else reaches the route's error boundary.
 */
export function financeQuery<T>(
  orgSlug: string,
  run: (scope: FinanceScope) => AsyncResult<T>,
): Promise<T> {
  return tenantQuery(orgSlug, async (scope) =>
    run({ ...scope, accounting: await getAccounting() }),
  );
}
