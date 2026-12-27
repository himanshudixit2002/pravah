import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { getTranslations } from 'next-intl/server';
import { OpeningBalancesForm } from '../components/opening-balances-form';
import { PeriodsBoard } from '../components/periods-board';
import { type CloseYearReview } from '../components/close-year-wizard';
import { selectableAccounts, toAccountOption } from '../model/account-options';
import { valueOrFail, valueOrNull } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { addDays } from '../shared/dates';

/**
 * Fiscal years and months with lock and unlock, the year-end close wizard per open year, and the
 * opening balances import. The current year is created on first visit (`EnsurePeriod`), so a new
 * business always sees this year's months.
 */
export async function PeriodsView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, today } = context;
  await accounting.queries.ensurePeriod.execute({ date: today }, actor.ctx);
  const [years, periods, status, accounts, t] = await Promise.all([
    accounting.queries.listFiscalYears.execute({}, actor.ctx),
    accounting.queries.listPeriods.execute({}, actor.ctx),
    accounting.queries.getAccountingStatus.execute({ asOf: today }, actor.ctx),
    accounting.queries.listAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.periods'),
  ]);
  const fiscalYears = [...valueOrFail(years)].sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  );
  const allPeriods = valueOrFail(periods);
  const statusValue = valueOrNull(status);
  const openYears = fiscalYears.filter((year) => year.status === 'open');
  const profits = await Promise.all(
    openYears.map(async (year) => {
      const result = await accounting.queries.getProfitAndLoss.execute(
        { from: year.startDate, to: year.endDate },
        actor.ctx,
      );
      return [
        year.id,
        valueOrNull(result)?.netProfit ?? { amount: '0', currency: context.currency },
      ] as const;
    }),
  );
  const unmatched =
    statusValue?.bankAccounts.reduce((sum, bank) => sum + bank.unmatchedLines, 0) ?? 0;
  const reviews: Record<string, CloseYearReview> = Object.fromEntries(
    openYears.map((year) => [
      year.id,
      {
        openPeriods: allPeriods.filter(
          (period) => period.fiscalYearId === year.id && period.status === 'open',
        ).length,
        pendingApprovals: statusValue?.pendingApprovals ?? 0,
        draftJournals: statusValue?.draftJournals ?? 0,
        unmatchedLines: unmatched,
        netProfit: profits.find(([id]) => id === year.id)?.[1] ?? {
          amount: '0',
          currency: context.currency,
        },
        earlierYearOpen: openYears.some((other) => other.startDate < year.startDate),
      },
    ]),
  );
  const earliest = fiscalYears.at(-1);
  const canLock = context.can.lockPeriod && context.features['accounting.full'];
  return (
    <div className="grid gap-6">
      <PeriodsBoard
        orgSlug={context.orgSlug}
        fiscalYears={fiscalYears}
        periods={allPeriods}
        today={today}
        canLock={canLock}
        reviews={reviews}
      />
      {context.can.post && context.features['accounting.full'] ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('openingBalancesTitle')}</CardTitle>
            <p className="text-sm text-muted-foreground">{t('openingBalancesDescription')}</p>
          </CardHeader>
          <CardContent>
            <OpeningBalancesForm
              orgSlug={context.orgSlug}
              accounts={selectableAccounts(valueOrFail(accounts).map(toAccountOption))}
              currency={context.currency}
              defaultDate={earliest ? addDays(earliest.startDate, -1) : today}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
