import { chartTemplates, templateKeyForBusinessType } from '@pravah/accounting';
import { BookOpen } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { ChartOfAccounts } from '../components/chart-of-accounts';
import { ChartTemplatePicker } from '../components/chart-template-picker';
import { toAccountOption } from '../model/account-options';
import { closingBalances, naturalBalance } from '../model/balances';
import { valueOrFail } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { fiscalYearOf } from '../shared/dates';

/** The chart of accounts with this fiscal year's closing balances; a template picker when empty. */
export async function ChartView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, today } = context;
  const year = fiscalYearOf(today, context.fiscalYearStartMonth);
  const range = { from: year.from, to: today };
  const [accounts, trialBalance, t] = await Promise.all([
    accounting.queries.listAccounts.execute({ includeInactive: true }, actor.ctx),
    accounting.queries.getTrialBalance.execute(range, actor.ctx),
    getTranslations('dashboard.accounting.chart'),
  ]);
  const list = valueOrFail(accounts);
  if (list.length === 0) {
    return (
      <EmptyPageState
        icon={<BookOpen />}
        title={t('emptyTitle')}
        description={t('emptyDescription')}
        action={
          context.can.post ? (
            <ChartTemplatePicker
              orgSlug={context.orgSlug}
              suggested={templateKeyForBusinessType(actor.organization.businessType)}
              templates={chartTemplates().map((template) => ({
                key: template.key,
                accountCount: template.accounts.length,
              }))}
            />
          ) : undefined
        }
      />
    );
  }
  const debitPositive = closingBalances(valueOrFail(trialBalance));
  const balances = Object.fromEntries(
    list.map((account) => [
      account.id,
      naturalBalance(debitPositive.get(account.id) ?? '0', account.normalBalance),
    ]),
  );
  return (
    <ChartOfAccounts
      orgSlug={context.orgSlug}
      accounts={list.map(toAccountOption)}
      balances={balances}
      currency={context.currency}
      range={range}
      canEdit={context.can.post}
    />
  );
}
