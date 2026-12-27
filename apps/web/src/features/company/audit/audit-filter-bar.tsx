'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { X } from 'lucide-react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { ACTOR_TYPES, auditSearch, type AuditFilterValues } from './audit-filters';

const ANY = 'any';

/**
 * Filters of the audit log, applied to the URL on submit (the page renders the matching entries on
 * the server); changing filters always goes back to the newest entries.
 */
export function AuditFilterBar({ values }: { readonly values: AuditFilterValues }) {
  const t = useTranslations('dashboard.company.audit.filters');
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const [draft, setDraft] = useState(values);
  const [pending, startTransition] = useTransition();
  const filtered = Boolean(values.action || values.subject || values.actor || values.from || values.to);

  const navigate = (next: Partial<AuditFilterValues>) =>
    startTransition(() => {
      const query = auditSearch(next);
      router.replace(`${pathname}${query ? `?${query}` : ''}` as Route, { scroll: false });
    });

  const apply = (event: FormEvent) => {
    event.preventDefault();
    navigate({ ...draft, cursor: '' });
  };

  return (
    <form
      onSubmit={apply}
      aria-busy={pending}
      className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_10rem_9rem_9rem_auto] lg:items-end"
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-action`}>{t('action')}</Label>
        <Input
          id={`${id}-action`}
          value={draft.action}
          placeholder={t('actionPlaceholder')}
          spellCheck={false}
          onChange={(event) => setDraft({ ...draft, action: event.target.value.trim().toLowerCase() })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-subject`}>{t('subject')}</Label>
        <Input
          id={`${id}-subject`}
          value={draft.subject}
          placeholder={t('subjectPlaceholder')}
          spellCheck={false}
          onChange={(event) => setDraft({ ...draft, subject: event.target.value.trim().toLowerCase() })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label id={`${id}-actor`}>{t('actor')}</Label>
        <SimpleSelect
          aria-labelledby={`${id}-actor`}
          value={draft.actor || ANY}
          onValueChange={(value) =>
            setDraft({ ...draft, actor: value === ANY ? '' : (value as AuditFilterValues['actor']) })
          }
          options={[
            { value: ANY, label: t('anyActor') },
            ...ACTOR_TYPES.map((type) => ({ value: type, label: t(`actors.${type}`) })),
          ]}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-from`}>{t('from')}</Label>
        <Input
          id={`${id}-from`}
          type="date"
          value={draft.from}
          max={draft.to || undefined}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-to`}>{t('to')}</Label>
        <Input
          id={`${id}-to`}
          type="date"
          value={draft.to}
          min={draft.from || undefined}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
        />
      </div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
        <Button type="submit" loading={pending}>
          {t('apply')}
        </Button>
        {filtered ? (
          <Button
            type="button"
            variant="ghost"
            leadingIcon={<X />}
            onClick={() => {
              setDraft({ action: '', subject: '', actor: '', from: '', to: '', cursor: '' });
              navigate({});
            }}
          >
            {t('clear')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
