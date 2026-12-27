import 'server-only';
import { getPublicPlans } from '@/server/query';
import { buildPricingTable, type PricingTable } from '../model/pricing';

/**
 * The pricing page's table from billing-plans' public catalogue (cached for hours and tagged
 * `plans` by the shell's helper, so an admin plan edit shows up without a deploy).
 */
export async function loadPricingTable(): Promise<PricingTable> {
  return buildPricingTable(await getPublicPlans());
}
