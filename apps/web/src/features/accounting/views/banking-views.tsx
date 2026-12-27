import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { Banknote, CircleAlert, CircleCheck, Landmark, Scale, Upload, Wallet } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { BankAccountDialog } from '../components/bank-account-dialog';
import { ReconcileWorkspace } from '../components/reconcile-workspace';
import { RuleDialog } from '../components/rule-dialog';
import { StatementImportWizard } from '../components/statement-import-wizard';
import { TransferDialog } from '../components/transfer-dialog';
import { accountLabel, toAccountOption } from '../model/account-options';
import { closingBalances } from '../model/balances';
import { valueOrFail, valueOrNull } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { addDays, fiscalYearOf } from '../shared/dates';
import { financePaths } from '../shared/paths';

/**
 * Bank, UPI and petty-cash accounts with their ledger balance and reconciliation state, the
 * transfer and add actions, and the categorisation rules the statement screen applies.
 */
export async function BankingView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, today, currency } = context;
  const year = fiscalYearOf(today, context.fiscalYearStartMonth);
  const [banks, trialBalance, status, rules, accounts, t] = await Promise.all([
    accounting.queries.listBankAccounts.execute({}, actor.ctx),
    accounting.queries.getTrialBalance.execute({ from: year.from, to: today }, actor.ctx),
    accounting.queries.getAccountingStatus.execute({ asOf: today }, actor.ctx),
    accounting.queries.listReconciliationRules.execute({}, actor.ctx),
    accounting.queries.listAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.banking'),
  ]);
  const balances = closingBalances(valueOrFail(trialBalance));
  const statusByBank = new Map(
    (valueOrNull(status)?.bankAccounts ?? []).map((row) => [row.bankAccountId, row]),
  );
  const bankList = valueOrFail(banks);
  const accountOptions = valueOrFail(accounts).map(toAccountOption);
  const paths = financePaths(context.orgSlug);
  const full = context.features['accounting.full'];
  const canReconcile = context.can.reconcile && full;
  const bankChoices = bankList.map((bank) => ({ id: bank.id, name: bank.name }));
  const accountName = (id: string) => {
    const account = accountOptions.find((candidate) => candidate.id === id);
    return account ? accountLabel(account) : '';
  };

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap gap-2">
        {context.can.reconcile ? (
          <>
            <BankAccountDialog orgSlug={context.orgSlug} currency={currency} today={today} />
            <BankAccountDialog
              orgSlug={context.orgSlug}
              currency={currency}
              today={today}
              pettyCash
            />
          </>
        ) : null}
        {context.can.post && full ? (
          <TransferDialog
            orgSlug={context.orgSlug}
            bankAccounts={bankChoices}
            currency={currency}
            today={today}
          />
        ) : null}
        {canReconcile && bankList.length > 0 ? (
          <Button asChild variant="outline" leadingIcon={<Upload />}>
            <Link href={paths.accounting.importStatement()}>{t('importStatement')}</Link>
          </Button>
        ) : null}
      </div>

      {bankList.length === 0 ? (
        <EmptyPageState
          icon={<Landmark />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {bankList.map((bank) => {
            const state = statusByBank.get(bank.id);
            const balance = balances.get(bank.accountId) ?? '0';
            return (
              <li key={bank.id}>
                <Card className="h-full">
                  <CardHeader className="flex flex-row items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <CardTitle className="flex items-center gap-2 text-base">
                        {bank.isPettyCash ? (
                          <Wallet aria-hidden="true" className="size-4 text-primary" />
                        ) : (
                          <Banknote aria-hidden="true" className="size-4 text-primary" />
                        )}
                        {bank.name}
                      </CardTitle>
                      <p className="text-xs text-muted-foreground">
                        {bank.isPettyCash
                          ? t('pettyCash')
                          : [bank.bankName, bank.accountNumberMasked, bank.ifsc]
                              .filter(Boolean)
                              .join(' · ') || t('noDetails')}
                      </p>
                      {bank.upiId ? (
                        <p className="text-xs text-muted-foreground">
                          {t('upi', { id: bank.upiId })}
                        </p>
                      ) : null}
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-3">
                    <Link
                      href={paths.reports.generalLedger(bank.accountId, {
                        from: year.from,
                        to: today,
                      })}
                      className="w-fit underline-offset-4 hover:underline"
                    >
                      <MoneyText value={{ amount: balance, currency }} emphasis="hero" />
                    </Link>
                    {state ? (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {state.unmatchedLines > 0 ? (
                          <Badge variant="warning" icon={<CircleAlert />}>
                            {t('unmatched', { count: state.unmatchedLines })}
                          </Badge>
                        ) : (
                          <Badge variant="success" icon={<CircleCheck />}>
                            {t('allMatched')}
                          </Badge>
                        )}
                        <span className="text-muted-foreground">
                          {state.lastReconciledDate
                            ? t('lastReconciled', { date: state.lastReconciledDate })
                            : t('neverReconciled')}
                        </span>
                      </div>
                    ) : null}
                    {context.can.view ? (
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm" leadingIcon={<Scale />}>
                          <Link href={paths.accounting.reconcile(bank.id)}>{t('reconcile')}</Link>
                        </Button>
                        {canReconcile ? (
                          <Button asChild size="sm" variant="ghost" leadingIcon={<Upload />}>
                            <Link href={paths.accounting.importStatement(bank.id)}>
                              {t('import')}
                            </Link>
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="grid gap-1">
            <CardTitle className="text-base">{t('rulesTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('rulesDescription')}</p>
          </div>
          {canReconcile ? (
            <RuleDialog
              orgSlug={context.orgSlug}
              accounts={accountOptions}
              bankAccounts={bankChoices}
              currency={currency}
            />
          ) : null}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {valueOrFail(rules).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('rulesEmpty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('ruleColumns.pattern')}</TableHead>
                  <TableHead>{t('ruleColumns.account')}</TableHead>
                  <TableHead>{t('ruleColumns.scope')}</TableHead>
                  <TableHead className="text-right">{t('ruleColumns.priority')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {valueOrFail(rules).map((rule) => (
                  <TableRow key={rule.id} className={rule.isActive ? '' : 'opacity-60'}>
                    <TableCell>
                      <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{rule.pattern}</code>
                      {rule.direction ? (
                        <Badge variant="outline" size="sm" className="ml-2">
                          {rule.direction === 'debit' ? t('moneyOut') : t('moneyIn')}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>{accountName(rule.accountId)}</TableCell>
                    <TableCell>
                      {rule.bankAccountId
                        ? (bankList.find((bank) => bank.id === rule.bankAccountId)?.name ?? '')
                        : t('allBankAccounts')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{rule.priority}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** The statement import wizard for a chosen (or the first) bank account. */
export async function ImportStatementView({
  context,
  bankAccountId,
}: {
  readonly context: FinanceContext;
  readonly bankAccountId: string | null;
}) {
  const [banks, t] = await Promise.all([
    context.accounting.queries.listBankAccounts.execute({}, context.actor.ctx),
    getTranslations('dashboard.accounting.import'),
  ]);
  const list = valueOrFail(banks);
  if (list.length === 0) {
    return (
      <EmptyPageState
        icon={<Landmark />}
        title={t('noBankAccounts')}
        action={
          <Button asChild>
            <Link href={financePaths(context.orgSlug).accounting.banking()}>
              {t('addBankAccount')}
            </Link>
          </Button>
        }
      />
    );
  }
  return (
    <StatementImportWizard
      orgSlug={context.orgSlug}
      bankAccounts={list.map((bank) => ({ id: bank.id, name: bank.name }))}
      defaultBankAccountId={list.some((bank) => bank.id === bankAccountId) ? bankAccountId : null}
    />
  );
}

/** Days of ledger shown before the oldest unmatched statement line, so its journal is in view. */
const LEDGER_LEAD_DAYS = 30;

/** The two-pane reconciliation of one bank account. */
export async function ReconcileView({
  context,
  bankAccountId,
}: {
  readonly context: FinanceContext;
  readonly bankAccountId: string;
}) {
  const { accounting, actor, today, currency } = context;
  const [banks, lines, reconciliations, accounts] = await Promise.all([
    accounting.queries.listBankAccounts.execute({}, actor.ctx),
    accounting.queries.listStatementLines.execute({ bankAccountId }, actor.ctx),
    accounting.queries.listReconciliations.execute({ bankAccountId }, actor.ctx),
    accounting.queries.listAccounts.execute({}, actor.ctx),
  ]);
  const bank = valueOrFail(banks).find((candidate) => candidate.id === bankAccountId);
  if (!bank) notFound();
  const statementLines = valueOrFail(lines);
  const unmatchedDates = statementLines
    .filter((line) => line.status === 'unmatched')
    .map((line) => line.txnDate)
    .sort();
  const firstDate =
    unmatchedDates[0] ??
    statementLines.map((line) => line.txnDate).sort()[0] ??
    addDays(today, -90);
  const ledger = valueOrFail(
    await accounting.queries.getGeneralLedger.execute(
      { accountId: bank.accountId, from: addDays(firstDate, -LEDGER_LEAD_DAYS), to: today },
      actor.ctx,
    ),
  );
  return (
    <ReconcileWorkspace
      orgSlug={context.orgSlug}
      bankAccount={{ id: bank.id, name: bank.name, currency: bank.currency || currency }}
      lines={statementLines}
      ledger={ledger}
      accounts={valueOrFail(accounts).map(toAccountOption)}
      reconciliations={valueOrFail(reconciliations)}
      today={today}
      canEdit={context.can.reconcile && context.features['accounting.full']}
    />
  );
}

/** The bank account's name for the reconcile page title (404 when it is not this org's). */
export async function loadBankAccountName(
  context: FinanceContext,
  bankAccountId: string,
): Promise<string> {
  const banks = valueOrFail(
    await context.accounting.queries.listBankAccounts.execute({}, context.actor.ctx),
  );
  const bank = banks.find((candidate) => candidate.id === bankAccountId);
  if (!bank) notFound();
  return bank.name;
}
