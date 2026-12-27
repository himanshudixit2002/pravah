import { Badge } from '@pravah/ui-web/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Label } from '@pravah/ui-web/components/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { Building2 } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { MoneyText } from '@/components/money-text';
import { BudgetGrid } from '../components/budget-grid';
import {
  AddFixedAssetDialog,
  DisposeAssetDialog,
  RunDepreciationButton,
} from '../components/fixed-asset-dialogs';
import { FiscalYearSelect } from '../components/fiscal-year-select';
import { selectableAccounts, toAccountOption } from '../model/account-options';
import { valueOrFail } from '../server/results';
import { type FinanceContext } from '../server/scope';
import { financePaths } from '../shared/paths';

/** Budgets against actuals for one fiscal year (`?fy=`; the current one by default). */
export async function BudgetsView({
  context,
  fiscalYearId,
}: {
  readonly context: FinanceContext;
  readonly fiscalYearId: string | null;
}) {
  const { accounting, actor, today } = context;
  await accounting.queries.ensurePeriod.execute({ date: today }, actor.ctx);
  const [years, accounts, t] = await Promise.all([
    accounting.queries.listFiscalYears.execute({}, actor.ctx),
    accounting.queries.listAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.budgets'),
  ]);
  const fiscalYears = [...valueOrFail(years)].sort((a, b) =>
    b.startDate.localeCompare(a.startDate),
  );
  const selected =
    fiscalYears.find((year) => year.id === fiscalYearId) ??
    fiscalYears.find((year) => year.startDate <= today && today <= year.endDate) ??
    fiscalYears[0];
  if (!selected) {
    return <EmptyPageState title={t('noYears')} />;
  }
  const report = valueOrFail(
    await accounting.queries.getBudgetVsActual.execute({ fiscalYearId: selected.id }, actor.ctx),
  );
  return (
    <div className="grid gap-4">
      <div className="grid max-w-xs gap-1.5">
        <Label htmlFor="budget-year">{t('fiscalYear')}</Label>
        <FiscalYearSelect
          id="budget-year"
          years={fiscalYears.map((year) => ({ id: year.id, label: year.label }))}
          value={selected.id}
        />
      </div>
      <BudgetGrid
        orgSlug={context.orgSlug}
        fiscalYearId={selected.id}
        report={report}
        accounts={selectableAccounts(valueOrFail(accounts).map(toAccountOption), [
          'income',
          'expense',
        ])}
        currency={context.currency}
        canEdit={context.can.post}
      />
    </div>
  );
}

/** The fixed-asset register with the add and run-depreciation actions. */
export async function AssetsView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, today, currency } = context;
  const [assets, banks, t] = await Promise.all([
    accounting.queries.listFixedAssets.execute({}, actor.ctx),
    accounting.queries.listBankAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.assets'),
  ]);
  const list = valueOrFail(assets);
  const paths = financePaths(context.orgSlug).accounting;
  return (
    <div className="grid gap-4">
      {context.can.post ? (
        <div className="flex flex-wrap gap-2">
          <AddFixedAssetDialog
            orgSlug={context.orgSlug}
            bankAccounts={valueOrFail(banks).map((bank) => ({ id: bank.id, name: bank.name }))}
            currency={currency}
            today={today}
          />
          {list.length > 0 ? (
            <RunDepreciationButton orgSlug={context.orgSlug} today={today} />
          ) : null}
        </div>
      ) : null}
      {list.length === 0 ? (
        <EmptyPageState
          icon={<Building2 />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.name')}</TableHead>
                <TableHead>{t('columns.purchased')}</TableHead>
                <TableHead>{t('columns.method')}</TableHead>
                <TableHead className="text-right">{t('columns.cost')}</TableHead>
                <TableHead className="text-right">{t('columns.salvage')}</TableHead>
                <TableHead>{t('columns.status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((asset) => (
                <TableRow key={asset.id}>
                  <TableCell className="font-medium">
                    <Link href={paths.asset(asset.id)} className="text-primary hover:underline">
                      {asset.name}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums">{asset.purchaseDate}</TableCell>
                  <TableCell>
                    {asset.method === 'slm'
                      ? t('slmLife', { years: asset.lifeYears })
                      : t('wdvRate', { rate: Number(asset.rateBasisPoints ?? '0') / 100 })}
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={asset.cost} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={asset.salvage} />
                  </TableCell>
                  <TableCell>
                    <Badge variant={asset.status === 'active' ? 'success' : 'secondary'} size="sm">
                      {t(`status.${asset.status}`)}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** One asset's month-by-month depreciation schedule, with dispose and run actions. */
export async function AssetDetailView({
  context,
  assetId,
}: {
  readonly context: FinanceContext;
  readonly assetId: string;
}) {
  const { accounting, actor, today, currency } = context;
  const [schedule, banks, t] = await Promise.all([
    accounting.queries.getDepreciationSchedule.execute({ assetId }, actor.ctx),
    accounting.queries.listBankAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.assets'),
  ]);
  const { asset, schedule: entries } = valueOrFail(schedule);
  const paths = financePaths(context.orgSlug).accounting;
  const posted = entries.filter((entry) => entry.journalId !== null);
  const bookValue = posted.at(-1)?.closingBookValue ?? asset.cost;
  return (
    <div className="grid gap-6">
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">{t('columns.cost')}</span>
            <MoneyText value={asset.cost} emphasis="strong" />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">{t('bookValue')}</span>
            <MoneyText value={bookValue} emphasis="strong" />
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">{t('columns.method')}</span>
            <span className="text-sm">
              {asset.method === 'slm'
                ? t('slmLife', { years: asset.lifeYears })
                : t('wdvRate', { rate: Number(asset.rateBasisPoints ?? '0') / 100 })}
            </span>
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-muted-foreground">{t('columns.status')}</span>
            <Badge variant={asset.status === 'active' ? 'success' : 'secondary'} className="w-fit">
              {t(`status.${asset.status}`)}
            </Badge>
          </div>
        </CardContent>
      </Card>
      {asset.status === 'active' && context.can.post ? (
        <div className="flex flex-wrap gap-2">
          <RunDepreciationButton orgSlug={context.orgSlug} today={today} assetId={asset.id} />
          <DisposeAssetDialog
            orgSlug={context.orgSlug}
            asset={{ id: asset.id, name: asset.name, version: asset.version }}
            bankAccounts={valueOrFail(banks).map((bank) => ({ id: bank.id, name: bank.name }))}
            currency={currency}
            today={today}
          />
        </div>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('scheduleTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="max-h-[36rem] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('scheduleColumns.month')}</TableHead>
                <TableHead>{t('scheduleColumns.fiscalYear')}</TableHead>
                <TableHead className="text-right">{t('scheduleColumns.opening')}</TableHead>
                <TableHead className="text-right">{t('scheduleColumns.depreciation')}</TableHead>
                <TableHead className="text-right">{t('scheduleColumns.closing')}</TableHead>
                <TableHead>{t('scheduleColumns.posted')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.periodStart}>
                  <TableCell className="tabular-nums">{entry.periodStart.slice(0, 7)}</TableCell>
                  <TableCell>{entry.fiscalYearLabel}</TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={entry.openingBookValue} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={entry.depreciation} />
                  </TableCell>
                  <TableCell className="text-right">
                    <MoneyText value={entry.closingBookValue} />
                  </TableCell>
                  <TableCell>
                    {entry.journalId ? (
                      <Link
                        href={paths.journal(entry.journalId)}
                        className="text-primary hover:underline"
                      >
                        {t('postedLink')}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{t('notPosted')}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

/** The asset's name for the page title (404 when it is not this organization's). */
export async function loadAssetName(context: FinanceContext, assetId: string): Promise<string> {
  const schedule = await context.accounting.queries.getDepreciationSchedule.execute(
    { assetId },
    context.actor.ctx,
  );
  return valueOrFail(schedule).asset.name;
}
