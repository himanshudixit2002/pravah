import { createSupabaseAccounting, type AccountingModule } from '@pravah/accounting';
import { type EntitlementService } from '@pravah/kernel';
import { type SupabaseClient } from '@supabase/supabase-js';
import { type Platform } from '../platform';

/**
 * accounting on the member's RLS client: every `acct_*` function re-checks `ledger.view`,
 * `ledger.post`, `period.lock` or `bank.reconcile`, and the SQL functions append their own outbox
 * events (`outboxAppendedBySql`). Plan features (`accounting.basic|full|advanced`) come from
 * billing-plans. Exports default to Tally XML; statements import from CSV.
 */
export function wireAccounting(
  client: SupabaseClient,
  platform: Platform,
  entitlements: EntitlementService,
): AccountingModule {
  return createSupabaseAccounting({
    supabase: client,
    entitlements,
    clock: platform.clock,
    ids: platform.ids,
  }).module;
}
