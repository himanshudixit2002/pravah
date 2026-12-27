import { Badge } from '@pravah/ui-web/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { getTranslations } from 'next-intl/server';
import { JournalForm } from '../components/journal-form';
import { RecurringJournalForm } from '../components/recurring-journal-form';
import { selectableAccounts, toAccountOption } from '../model/account-options';
import { parseRrule } from '../model/recurring-schedule';
import { valueOrFail } from '../server/results';
import { type FinanceContext } from '../server/scope';

/** The manual journal form with the active accounts, branches and the approval policy. */
export async function NewJournalView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor, container } = context;
  const [accounts, branches, settings] = await Promise.all([
    accounting.queries.listAccounts.execute({}, actor.ctx),
    container.organizations.queries.listBranches.execute(actor.ctx),
    accounting.queries.getAccountingSettings.execute({}, actor.ctx),
  ]);
  return (
    <JournalForm
      orgSlug={context.orgSlug}
      accounts={selectableAccounts(valueOrFail(accounts).map(toAccountOption))}
      branches={valueOrFail(branches).map((branch) => ({ id: branch.id, name: branch.name }))}
      defaultDate={context.today}
      currency={context.currency}
      requiresApproval={valueOrFail(settings).requireJournalApproval}
    />
  );
}

/** Recurring journal templates with their schedule, next run and status, plus the create form. */
export async function RecurringJournalsView({ context }: { readonly context: FinanceContext }) {
  const { accounting, actor } = context;
  const [templates, accounts, t] = await Promise.all([
    accounting.queries.listRecurringJournals.execute({}, actor.ctx),
    accounting.queries.listAccounts.execute({}, actor.ctx),
    getTranslations('dashboard.accounting.recurring'),
  ]);
  const list = valueOrFail(templates);
  const scheduleLabel = (rule: string) => {
    const schedule = parseRrule(rule);
    if (!schedule) return rule;
    const every = t(`every.${schedule.frequency}`, { count: schedule.interval });
    return schedule.dayOfMonth === null ? every : t('onDay', { every, day: schedule.dayOfMonth });
  };
  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('listTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {list.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('empty')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('columns.name')}</TableHead>
                  <TableHead>{t('columns.schedule')}</TableHead>
                  <TableHead>{t('columns.nextRun')}</TableHead>
                  <TableHead>{t('columns.lastRun')}</TableHead>
                  <TableHead>{t('columns.status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((template) => (
                  <TableRow key={template.id}>
                    <TableCell>
                      <span className="block font-medium">{template.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {template.narration}
                      </span>
                    </TableCell>
                    <TableCell>{scheduleLabel(template.schedule)}</TableCell>
                    <TableCell className="tabular-nums">{template.nextRunAt}</TableCell>
                    <TableCell className="tabular-nums">
                      {template.lastRunAt ?? t('never')}
                    </TableCell>
                    <TableCell>
                      <Badge variant={template.isActive ? 'success' : 'secondary'} size="sm">
                        {template.isActive ? t('active') : t('paused')}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {context.can.post && context.features['accounting.full'] ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('form.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <RecurringJournalForm
              orgSlug={context.orgSlug}
              accounts={selectableAccounts(valueOrFail(accounts).map(toAccountOption))}
              currency={context.currency}
              today={context.today}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
