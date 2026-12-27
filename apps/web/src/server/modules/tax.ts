import { asSupabaseLike, createSupabaseTax, type TaxModule } from '@pravah/tax';
import { type SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TIME_ZONE } from '@/i18n/config';
import { type Platform } from '../platform';

/**
 * tax on the user client: the HSN master and the rate schedule are readable by every signed-in
 * user, the GST ledger and returns (GSTR-1/3B, HSN summary) by members with `ledger.view`. GST
 * periods are Indian, so the period time zone is IST for every organization. The default regime
 * registry holds India; another country is one more `register` call here.
 */
export function wireTax(client: SupabaseClient, platform: Platform): TaxModule {
  return createSupabaseTax({
    client: asSupabaseLike(client),
    ids: platform.ids,
    clock: platform.clock,
    logger: platform.logger,
    timeZone: DEFAULT_TIME_ZONE,
  });
}
