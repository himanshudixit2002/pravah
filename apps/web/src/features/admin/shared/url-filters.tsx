'use client';

import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect, type SelectOption } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { useEffect, useId, useState } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { cn } from '@/lib/cn';

/** Stands for "no filter" in a select (Radix Select needs a non-empty value). */
export const ANY_OPTION = '__any__';

/**
 * A select bound to one query parameter: choosing a value rewrites the URL (first page again) and
 * the server renders the filtered list. With `defaultValue`, the list has a default (the open
 * queue) that keeps the URL clean; without it, an "any" option clears the filter.
 */
export function UrlSelectFilter({
  param,
  label,
  options,
  anyLabel,
  defaultValue,
  className,
}: {
  readonly param: string;
  readonly label: string;
  readonly options: readonly SelectOption[];
  /** Label of the "no filter" option; omit when the list always filters (`defaultValue`). */
  readonly anyLabel?: string;
  readonly defaultValue?: string;
  readonly className?: string;
}) {
  const id = useId();
  const { searchParams, update, pending } = useTableUrl();
  const fallback = defaultValue ?? ANY_OPTION;
  const raw = searchParams.get(param);
  const known = options.some((option) => option.value === raw);
  const value = raw !== null && known ? raw : fallback;
  const choices: readonly SelectOption[] =
    anyLabel === undefined ? options : [{ value: ANY_OPTION, label: anyLabel }, ...options];
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label id={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <SimpleSelect
        aria-labelledby={id}
        value={value}
        disabled={pending}
        options={choices}
        className="w-full sm:w-44"
        onValueChange={(next) =>
          update({ filters: { [param]: next === fallback || next === ANY_OPTION ? null : next } })
        }
      />
    </div>
  );
}

/** A switch bound to a `?param=1` flag (for example "show expired entries"). */
export function UrlSwitchFilter({
  param,
  label,
  className,
}: {
  readonly param: string;
  readonly label: string;
  readonly className?: string;
}) {
  const { searchParams, update, pending } = useTableUrl();
  return (
    <Switch
      className={className}
      label={label}
      disabled={pending}
      checked={searchParams.get(param) === '1'}
      onCheckedChange={(checked) => update({ filters: { [param]: checked ? '1' : null } })}
    />
  );
}

const TEXT_DEBOUNCE_MS = 400;

/**
 * A free-text filter bound to one query parameter (a job name, an event type), applied a moment
 * after typing stops, like the table's search box.
 */
export function UrlTextFilter({
  param,
  label,
  placeholder,
  maxLength,
  className,
}: {
  readonly param: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly className?: string;
}) {
  const id = useId();
  const { searchParams, update } = useTableUrl();
  const applied = searchParams.get(param) ?? '';
  const [draft, setDraft] = useState(applied);
  // What this field last wrote to the URL, and the URL value last seen: when the URL changes for
  // another reason ("clear filters", Back), the field follows it instead of writing its text back.
  const [pushed, setPushed] = useState(applied);
  const [seen, setSeen] = useState(applied);
  if (applied !== seen) {
    setSeen(applied);
    if (applied !== pushed) setDraft(applied);
  }

  useEffect(() => {
    const value = draft.trim();
    if (value === applied) return undefined;
    const timer = window.setTimeout(() => {
      setPushed(value);
      update({ filters: { [param]: value || null } });
    }, TEXT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  });

  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        spellCheck={false}
        autoComplete="off"
        className="w-full sm:w-52"
        onChange={(event) => setDraft(event.target.value)}
      />
    </div>
  );
}
