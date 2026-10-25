import {
  ensureFeature,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type BranchId,
  type FeatureKey,
  type OrganizationId,
} from '@pravah/kernel';
import { type Account } from '../../domain/account';
import { AccountMapping } from '../../domain/account-mapping';
import { isoDate, type IsoDate } from '../../domain/dates';
import { type BalanceQuery } from '../../domain/ports';
import { type AccountingSettings } from '../../domain/settings';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';

export interface ReportContext {
  readonly organizationId: OrganizationId;
  readonly accounts: readonly Account[];
  readonly mapping: AccountMapping;
  readonly settings: AccountingSettings;
  readonly currency: string;
}

/**
 * Permission + organisation (+ plan feature) + chart + settings: the preamble of every report
 * query. Core statements are on every plan; GST views need `accounting.full` and budgets
 * `accounting.advanced` (ADR-0080).
 */
export async function reportContext(
  deps: Pick<AccountingDeps, 'accounts' | 'settings' | 'entitlements'>,
  ctx: ActorContext,
  feature: FeatureKey | null = null,
): AsyncResult<ReportContext> {
  const allowed = requireView(ctx);
  if (!allowed.ok) return allowed;
  const orgId = requireOrganization(ctx);
  if (!orgId.ok) return orgId;
  if (feature !== null) {
    const entitled = await ensureFeature(deps.entitlements, orgId.value, feature);
    if (!entitled.ok) return entitled;
  }
  const settings = await deps.settings.get(orgId.value);
  if (!settings.ok) return settings;
  const accounts = await deps.accounts.list(orgId.value, { includeInactive: true });
  if (!accounts.ok) return accounts;
  return ok({
    organizationId: orgId.value,
    accounts: accounts.value,
    mapping: AccountMapping.fromAccounts(accounts.value),
    settings: settings.value,
    currency: settings.value.currency,
  });
}

export function balanceQuery(input: {
  readonly from: string | null;
  readonly to: string;
  readonly branchId: string | null;
  readonly includeClosing?: boolean | undefined;
}): BalanceQuery {
  return {
    from: input.from === null ? null : isoDate(input.from),
    to: isoDate(input.to),
    branchId: input.branchId as BranchId | null,
    includeClosing: input.includeClosing ?? false,
  };
}

export function range(input: { readonly from: string; readonly to: string }): {
  from: IsoDate;
  to: IsoDate;
} {
  return { from: isoDate(input.from), to: isoDate(input.to) };
}
