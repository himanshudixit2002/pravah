'use client';

import { type AccountType } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Switch } from '@pravah/ui-web/components/switch';
import { ChevronRight, Pencil, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { MoneyText } from '@/components/money-text';
import { type AccountOption } from '../model/account-options';
import { buildChartTree, type ChartNode } from '../model/chart-tree';
import { financePaths } from '../shared/paths';
import { AccountFormDialog } from './account-form-dialog';
import { useGroupLabel } from './labels';

export interface ChartOfAccountsProps {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  /** Closing balance per account id (minor units, signed by the account's normal side). */
  readonly balances: Readonly<Record<string, string>>;
  readonly currency: string;
  /** The range the balances cover, for the general-ledger drill-down. */
  readonly range: { readonly from: string; readonly to: string };
  readonly canEdit: boolean;
}

/**
 * The chart as a tree: type → group → accounts nested under their parents, each with its balance
 * linking to its general ledger. Search filters across every level; editing opens the form dialog.
 */
export function ChartOfAccounts({
  orgSlug,
  accounts,
  balances,
  currency,
  range,
  canEdit,
}: ChartOfAccountsProps) {
  const t = useTranslations('dashboard.accounting.chart');
  const tTypes = useTranslations('dashboard.accounting.types');
  const groupLabel = useGroupLabel();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [dialog, setDialog] = useState<{
    readonly account: AccountOption | null;
    readonly type: AccountType;
  } | null>(null);
  const sections = useMemo(
    () =>
      buildChartTree(accounts, {
        query,
        includeInactive,
        balances: new Map(Object.entries(balances)),
      }),
    [accounts, balances, includeInactive, query],
  );
  const paths = financePaths(orgSlug).reports;

  const renderNode = (node: ChartNode, depth: number) => (
    <li key={node.account.id}>
      <div
        className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50"
        style={{ paddingInlineStart: `${0.5 + depth * 1.25}rem` }}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          {depth > 0 ? (
            <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
          ) : null}
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {node.account.code}
          </span>
          <span className="truncate text-sm font-medium">{node.account.name}</span>
          {node.account.isSystem ? (
            <Badge variant="outline" size="sm">
              {t('system')}
            </Badge>
          ) : null}
          {node.account.isBank ? (
            <Badge variant="info" size="sm">
              {t('bank')}
            </Badge>
          ) : null}
          {node.account.isCash ? (
            <Badge variant="info" size="sm">
              {t('cash')}
            </Badge>
          ) : null}
          {!node.account.isActive ? (
            <Badge variant="secondary" size="sm">
              {t('inactive')}
            </Badge>
          ) : null}
        </span>
        {node.balance !== null ? (
          <Link
            href={paths.generalLedger(node.account.id, range)}
            className="rounded-sm text-sm underline-offset-4 hover:underline"
            aria-label={t('openLedger', { name: node.account.name })}
          >
            <MoneyText value={{ amount: node.balance, currency }} />
          </Link>
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
        {canEdit ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('edit', { name: node.account.name })}
            onClick={() => setDialog({ account: node.account, type: node.account.type })}
          >
            <Pencil aria-hidden="true" />
          </Button>
        ) : (
          <span />
        )}
      </div>
      {node.children.length > 0 ? (
        <ul>{node.children.map((child) => renderNode(child, depth + 1))}</ul>
      ) : null}
    </li>
  );

  return (
    <div className="grid gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id={`${searchId}-inactive`}
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
            <Label htmlFor={`${searchId}-inactive`} className="font-normal">
              {t('showInactive')}
            </Label>
          </div>
          {canEdit ? (
            <Button
              leadingIcon={<Plus />}
              onClick={() => setDialog({ account: null, type: 'expense' })}
            >
              {t('newAccount')}
            </Button>
          ) : null}
        </div>
      </div>
      {sections.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t('noMatches')}
        </p>
      ) : (
        sections.map((section) => (
          <section
            key={section.type}
            aria-labelledby={`${searchId}-${section.type}`}
            className="rounded-xl border border-border bg-card"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 id={`${searchId}-${section.type}`} className="text-base font-semibold">
                {tTypes(section.type)}
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {t('accountCount', { count: section.accountCount })}
                </span>
                {canEdit ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('addTo', { type: tTypes(section.type) })}
                    onClick={() => setDialog({ account: null, type: section.type })}
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="grid gap-3 p-2 sm:p-3">
              {section.groups.map((group) => (
                <div key={group.groupKey}>
                  <h3 className="px-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {groupLabel(group.groupKey)}
                  </h3>
                  <ul>{group.nodes.map((node) => renderNode(node, 0))}</ul>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
      {dialog ? (
        <AccountFormDialog
          orgSlug={orgSlug}
          accounts={accounts}
          account={dialog.account}
          defaultType={dialog.type}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}
