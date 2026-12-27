import 'server-only';
import { type AccountingModule } from '@pravah/accounting';
import { getContainer } from '@/server/container';

/**
 * The accounting module for this request, from the composition root (member's RLS client: every
 * `acct_*` function re-checks `ledger.view`, `ledger.post`, `period.lock` or `bank.reconcile`;
 * plan features through billing-plans' `EntitlementService`). The finance features read it
 * through this one function, so their code never depends on how the container is built.
 */
export async function getAccounting(): Promise<AccountingModule> {
  return (await getContainer()).accounting;
}
