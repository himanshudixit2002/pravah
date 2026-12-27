'use client';

import { NOTE_MAX_LENGTH } from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { useActionErrorMessage, useActionRunner } from '@/features/sales/common/use-action';
import { addNoteAction, tagCustomerAction } from '../../server/actions';

/** The tags that changed between two lists (what the module's `TagCustomer` takes). */
export function tagChanges(
  before: readonly string[],
  after: readonly string[],
): { readonly add: string[]; readonly remove: string[] } {
  const norm = (tag: string) => tag.trim().toLowerCase();
  const was = new Set(before.map(norm));
  const now = new Set(after.map(norm).filter(Boolean));
  return {
    add: [...now].filter((tag) => !was.has(tag)),
    remove: [...was].filter((tag) => !now.has(tag)),
  };
}

/** Tags edit in place: the chips update at once and roll back if the module refuses. */
export function TagsCard({
  orgSlug,
  customerId,
  tags,
  canManage,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly tags: readonly string[];
  readonly canManage: boolean;
}) {
  const t = useTranslations('dashboard.customers.tags');
  const messageFor = useActionErrorMessage();
  const [, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic<readonly string[]>(tags);

  const change = (next: string[]) => {
    const { add, remove } = tagChanges(tags, next);
    if (add.length === 0 && remove.length === 0) return;
    startTransition(async () => {
      setOptimistic(next);
      const result = await tagCustomerAction({
        orgSlug,
        input: {
          customerId,
          ...(add.length > 0 ? { add } : {}),
          ...(remove.length > 0 ? { remove } : {}),
        },
      });
      if (result.ok) toast.success(t('saved'));
      else toast.error(messageFor(result.error));
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {canManage ? (
          <TagInput
            value={optimistic}
            onChange={change}
            max={20}
            aria-label={t('title')}
            labels={{ placeholder: t('placeholder') }}
          />
        ) : optimistic.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <p className="text-sm">{optimistic.join(', ')}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Dated notes (the module appends each as a line) with a box to add one. */
export function NotesCard({
  orgSlug,
  customerId,
  notes,
  canManage,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly notes: string | null;
  readonly canManage: boolean;
}) {
  const t = useTranslations('dashboard.customers.notes');
  const { pending, run } = useActionRunner();
  const [draft, setDraft] = useState('');
  const lines = (notes ?? '').split('\n').filter((line) => line.trim() !== '');

  const add = () => {
    const note = draft.trim();
    if (note === '') return;
    run(() => addNoteAction({ orgSlug, input: { customerId, note } }), {
      success: t('added'),
      onSuccess: () => setDraft(''),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="grid max-h-64 gap-2 overflow-y-auto text-sm">
            {[...lines].reverse().map((line, index) => (
              <li key={`${index}-${line}`} className="rounded-md bg-muted/50 px-3 py-2 whitespace-pre-wrap">
                {line}
              </li>
            ))}
          </ul>
        )}
        {canManage ? (
          <div className="grid gap-2">
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              rows={2}
              maxLength={NOTE_MAX_LENGTH}
              placeholder={t('placeholder')}
              aria-label={t('placeholder')}
            />
            <div className="flex justify-end">
              <Button size="sm" onClick={add} loading={pending} disabled={draft.trim() === ''}>
                {t('add')}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
