import 'server-only';
import { type PlanDto } from '@pravah/billing-plans';
import { type BusinessPageDto, type CategoryNodeDto } from '@pravah/platform-admin';
import { type SelectOption } from '@pravah/ui-web/components/select';
import { readTableState, toUrlSearchParams } from '@/components/data-table/url-state';
import { BUSINESS_FILTER_KEYS, businessSearchInput, uuidParam } from '../model/filters';
import { firstParam, type SearchParamsRecord } from '../shared/search-params';
import { loadAdminScope, valueOrFail, valueOrNull } from '../server/scope';

export interface BusinessesPageData {
  readonly page: BusinessPageDto;
  readonly plans: readonly PlanDto[];
  readonly planOptions: readonly SelectOption[];
  readonly typeOptions: readonly SelectOption[];
  readonly selectedId: string | undefined;
}

/** A category's name in the request's language. */
export function categoryName(node: Pick<CategoryNodeDto, 'nameEn' | 'nameHi'>, locale: string) {
  return locale.startsWith('hi') ? node.nameHi : node.nameEn;
}

/**
 * The business list for the URL's search and filters, every plan (hidden ones too: businesses can
 * be on them) and the business types (the taxonomy's top level) for the filters.
 */
export async function loadBusinessesPage(
  query: SearchParamsRecord,
  locale: string,
): Promise<BusinessesPageData> {
  const { platformAdmin, container, ctx } = await loadAdminScope();
  const state = readTableState(toUrlSearchParams(query), BUSINESS_FILTER_KEYS);
  const [page, plans, taxonomy] = await Promise.all([
    platformAdmin.queries.searchBusinesses.execute(businessSearchInput(state), ctx),
    container.billing.listPlans.execute({ includeHidden: true }, ctx),
    platformAdmin.queries.listCategoryTaxonomy.execute({ includeInactive: true }, ctx),
  ]);
  const planList = valueOrFail(plans);
  return {
    page: valueOrFail(page),
    plans: planList,
    planOptions: planList.map((plan) => ({ value: plan.code, label: plan.name })),
    typeOptions: (valueOrNull(taxonomy)?.nodes ?? []).map((node) => ({
      value: node.key,
      label: categoryName(node, locale),
    })),
    selectedId: uuidParam(firstParam(query.business)),
  };
}
