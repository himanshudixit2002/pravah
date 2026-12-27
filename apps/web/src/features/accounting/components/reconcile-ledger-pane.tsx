'use client';

import { type StatementLineDto } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Ban, Link2, Link2Off, MousePointerClick, PlusCircle } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { accountLabel, selectableAccounts, type AccountOption } from '../model/account-options';
import { matchCheck, suggestionsFor, type LedgerItem } from '../model/reconciliation';
import { absMinor, formatMinor } from '../shared/money';
import { financePaths } from '../shared/paths';

export interface ReconcileLedgerPaneProps {
  readonly orgSlug: string;
  readonly line: StatementLineDto | null;
  readonly items: readonly LedgerItem[];
  readonly accounts: readonly AccountOption[];
  readonly selectedJournalId: string | null;
  readonly canEdit: boolean;
  readonly busy: boolean;
  readonly currency: string;
  readonly onSelectJournal: (journalId: string) => void;
  readonly onMatch: (line: StatementLineDto, journalId: string) => void;
  readonly onCategorize: (line: StatementLineDto, accountId: string, narration: string) => void;
  readonly onExclude: (line: StatementLineDto) => void;
  readonly onUnmatch: (line: StatementLineDto) => void;
}

const OTHER_ENTRIES_SHOWN = 8;

/** The ledger side: suggestions for the selected line, other open entries, or a new entry. */
export function ReconcileLedgerPane(props: ReconcileLedgerPaneProps) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const headingId = useId();
  const { line, items, orgSlug } = props;
  const openItems = items.filter((item) => item.matchedLineId === null);
  return (
    <section aria-labelledby={headingId} className="grid content-start gap-3">
      <h2 id={headingId} className="text-base font-semibold">
        {t('ledgerEntries')}
      </h2>
      {line === null ? (
        <div className="grid gap-3">
          <p className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            <MousePointerClick aria-hidden="true" className="size-4 shrink-0" />
            {t('pickLine')}
          </p>
          <EntryList
            items={openItems.slice(0, OTHER_ENTRIES_SHOWN)}
            orgSlug={orgSlug}
            currency={props.currency}
            selectedJournalId={null}
            onSelect={null}
          />
        </div>
      ) : line.status === 'unmatched' ? (
        <UnmatchedLinePanel {...props} line={line} />
      ) : (
        <SettledLinePanel {...props} line={line} />
      )}
    </section>
  );
}

function UnmatchedLinePanel({
  orgSlug,
  line,
  items,
  accounts,
  selectedJournalId,
  canEdit,
  busy,
  currency,
  onSelectJournal,
  onMatch,
  onCategorize,
  onExclude,
}: ReconcileLedgerPaneProps & { readonly line: StatementLineDto }) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const locale = useLocale();
  const suggestions = suggestionsFor(line, items);
  const suggestedIds = new Set(suggestions.map((suggestion) => suggestion.item.journalId));
  const others = items.filter(
    (item) => item.matchedLineId === null && !suggestedIds.has(item.journalId),
  );
  const selected = items.find((item) => item.journalId === selectedJournalId) ?? null;
  const check = matchCheck(line, selected);
  return (
    <div className="grid gap-4">
      <div>
        <h3 className="mb-2 text-sm font-medium">{t('suggested')}</h3>
        {suggestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noSuggestions')}</p>
        ) : (
          <EntryList
            items={suggestions.map((suggestion) => suggestion.item)}
            bestJournalId={suggestions[0]?.item.journalId ?? null}
            orgSlug={orgSlug}
            currency={currency}
            selectedJournalId={selectedJournalId}
            onSelect={onSelectJournal}
          />
        )}
      </div>
      {others.length > 0 ? (
        <details className="group">
          <summary className="cursor-pointer text-sm font-medium">
            {t('otherEntries', { count: others.length })}
          </summary>
          <div className="mt-2">
            <EntryList
              items={others.slice(0, OTHER_ENTRIES_SHOWN * 3)}
              orgSlug={orgSlug}
              currency={currency}
              selectedJournalId={selectedJournalId}
              onSelect={onSelectJournal}
            />
          </div>
        </details>
      ) : null}
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/40 p-3">
          <Button
            leadingIcon={<Link2 />}
            disabled={!check.canMatch || busy}
            onClick={() => selected && onMatch(line, selected.journalId)}
          >
            {selected
              ? t('matchTo', { journal: selected.journalNumber ?? selected.narration })
              : t('match')}
          </Button>
          {selected && check.difference !== '0' ? (
            <p className="text-sm text-destructive" role="status">
              {t('amountDiffers', {
                amount: formatMinor(absMinor(check.difference), currency, locale),
              })}
            </p>
          ) : null}
          {!selected ? (
            <p className="text-xs text-muted-foreground">{t('selectEntryHint')}</p>
          ) : null}
        </div>
      ) : null}
      {canEdit ? (
        <CategorizeForm
          line={line}
          accounts={accounts}
          busy={busy}
          onSubmit={(accountId, narration) => onCategorize(line, accountId, narration)}
        />
      ) : null}
      {canEdit ? (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          leadingIcon={<Ban />}
          onClick={() => onExclude(line)}
          disabled={busy}
        >
          {t('exclude')}
        </Button>
      ) : null}
    </div>
  );
}

function CategorizeForm({
  line,
  accounts,
  busy,
  onSubmit,
}: {
  readonly line: StatementLineDto;
  readonly accounts: readonly AccountOption[];
  readonly busy: boolean;
  readonly onSubmit: (accountId: string, narration: string) => void;
}) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const id = useId();
  const [accountId, setAccountId] = useState<string | null>(line.categoryAccountId);
  const [narration, setNarration] = useState(line.narration.slice(0, 300));
  // A different line resets the form to that line's suggestion.
  const [forLine, setForLine] = useState(line.id);
  if (forLine !== line.id) {
    setForLine(line.id);
    setAccountId(line.categoryAccountId);
    setNarration(line.narration.slice(0, 300));
  }
  const options = selectableAccounts(accounts)
    .filter((account) => !account.isBank && !account.isCash)
    .map((account) => ({ value: account.id, label: accountLabel(account) }));
  return (
    <form
      className="grid gap-3 rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (accountId) onSubmit(accountId, narration.trim());
      }}
    >
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <PlusCircle aria-hidden="true" className="size-4" />
        {t('createEntry')}
      </h3>
      <p className="text-xs text-muted-foreground">{t('createEntryHint')}</p>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-account`}>{t('categoryAccount')}</Label>
        <Combobox
          id={`${id}-account`}
          options={options}
          value={accountId}
          onValueChange={setAccountId}
          labels={{
            placeholder: t('categoryPlaceholder'),
            searchPlaceholder: t('categorySearch'),
            empty: t('noAccounts'),
          }}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-narration`}>{t('entryNarration')}</Label>
        <Input
          id={`${id}-narration`}
          value={narration}
          maxLength={300}
          onChange={(event) => setNarration(event.target.value)}
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        className="justify-self-start"
        disabled={!accountId || narration.trim() === '' || busy}
      >
        {t('createEntryAction')}
      </Button>
    </form>
  );
}

function SettledLinePanel({
  orgSlug,
  line,
  items,
  canEdit,
  busy,
  currency,
  onUnmatch,
}: ReconcileLedgerPaneProps & { readonly line: StatementLineDto }) {
  const t = useTranslations('dashboard.accounting.reconcile');
  const matched = items.find((item) => item.journalId === line.matchedJournalId) ?? null;
  return (
    <div className="grid gap-3">
      <p className="text-sm">{line.status === 'excluded' ? t('lineExcluded') : t('lineMatched')}</p>
      {matched ? (
        <EntryList
          items={[matched]}
          orgSlug={orgSlug}
          currency={currency}
          selectedJournalId={null}
          onSelect={null}
        />
      ) : line.matchedJournalId ? (
        <Link
          className="text-sm text-primary underline-offset-4 hover:underline"
          href={financePaths(orgSlug).accounting.journal(line.matchedJournalId)}
        >
          {t('openJournal')}
        </Link>
      ) : null}
      {canEdit ? (
        <Button
          variant="outline"
          className="justify-self-start"
          leadingIcon={<Link2Off />}
          onClick={() => onUnmatch(line)}
          disabled={busy}
        >
          {line.status === 'excluded' ? t('include') : t('unmatch')}
        </Button>
      ) : null}
    </div>
  );
}

function EntryList({
  items,
  bestJournalId = null,
  orgSlug,
  currency,
  selectedJournalId,
  onSelect,
}: {
  readonly items: readonly LedgerItem[];
  readonly bestJournalId?: string | null;
  readonly orgSlug: string;
  readonly currency: string;
  readonly selectedJournalId: string | null;
  readonly onSelect: ((journalId: string) => void) | null;
}) {
  const t = useTranslations('dashboard.accounting.reconcile');
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noOpenEntries')}</p>;
  }
  return (
    <ul className="grid gap-2">
      {items.map((item) => {
        const selected = item.journalId === selectedJournalId;
        const body = (
          <>
            <span className="grid min-w-0 gap-0.5">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {item.journalNumber ?? t('unnumbered')}
                {item.journalId === bestJournalId ? (
                  <Badge variant="info" size="sm">
                    {t('bestMatch')}
                  </Badge>
                ) : null}
              </span>
              <span className="truncate text-xs text-muted-foreground">{item.narration}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{item.date}</span>
            </span>
            <MoneyText value={{ amount: item.amount, currency }} signed emphasis="strong" />
          </>
        );
        return (
          <li key={item.journalId}>
            {onSelect ? (
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(item.journalId)}
                className={cn(
                  'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3 text-left transition-colors duration-fast',
                  selected
                    ? 'border-primary bg-primary/5 ring-2 ring-primary/30'
                    : 'border-border hover:bg-muted/50',
                )}
              >
                {body}
              </button>
            ) : (
              <Link
                href={financePaths(orgSlug).accounting.journal(item.journalId)}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border p-3 hover:bg-muted/50"
              >
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
