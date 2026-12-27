'use client';

import {
  SEGMENT_NAME_MAX_LENGTH,
  type CustomerDto,
  type SegmentConditions,
  type SegmentDto,
  type SegmentPreviewDto,
} from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { toast } from '@pravah/ui-web/components/toaster';
import { Users } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { Alert } from '@/features/sales/common/alert';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import {
  fromSegmentConditions,
  newGroup,
  NodeIds,
  toSegmentConditions,
  type BuilderGroup,
} from '../../model/segment-builder';
import { previewSegmentAction, saveSegmentAction } from '../../server/actions';
import { SegmentBuilder } from './segment-builder';

const PREVIEW_DEBOUNCE_MS = 500;

/** The root of a saved segment's conditions (validated by the module when it was stored). */
function initialTree(segment: SegmentDto | null, ids: NodeIds): BuilderGroup {
  if (segment === null) return newGroup(ids);
  return fromSegmentConditions(segment.conditions as SegmentConditions, ids);
}

export type PreviewState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly preview: SegmentPreviewDto }
  | { readonly kind: 'error'; readonly message: string };

export interface SegmentEditorProps {
  readonly orgSlug: string;
  /** `null` for a new segment. */
  readonly segment: SegmentDto | null;
  readonly canManage: boolean;
  readonly onSaved: (segment: SegmentDto) => void;
}

/**
 * Name, conditions and a live preview: once the rows form valid conditions, the module counts the
 * matching customers (in SQL, the same evaluation membership uses) and shows a few of them.
 */
export function SegmentEditor({ orgSlug, segment, canManage, onSaved }: SegmentEditorProps) {
  const t = useTranslations('dashboard.customers.segments.editor');
  const format = useFormatter();
  const messageFor = useActionErrorMessage();
  const [ids] = useState(() => new NodeIds());
  const [name, setName] = useState(segment?.name ?? '');
  const [tree, setTree] = useState<BuilderGroup>(() => initialTree(segment, ids));
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  const [saving, startSaving] = useTransition();
  const readOnly = !canManage || segment?.isSystem === true;

  const built = useMemo(() => toSegmentConditions(tree), [tree]);
  const conditionsKey = built.ok ? JSON.stringify(built.conditions) : null;

  useEffect(() => {
    if (conditionsKey === null) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreview({ kind: 'loading' });
      const conditions: unknown = JSON.parse(conditionsKey);
      const result = await previewSegmentAction({ orgSlug, conditions });
      if (cancelled) return;
      setPreview(
        result.ok
          ? { kind: 'ready', preview: result.data }
          : { kind: 'error', message: messageFor(result.error) },
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [conditionsKey, orgSlug, messageFor]);

  const save = () => {
    if (!built.ok || name.trim() === '') return;
    startSaving(async () => {
      const result = await saveSegmentAction({
        orgSlug,
        segmentId: segment?.id ?? null,
        version: segment?.version ?? null,
        name: name.trim(),
        conditions: built.conditions,
      });
      if (!result.ok) {
        toast.error(messageFor(result.error));
        return;
      }
      toast.success(t('saved', { name: result.data.name }));
      onSaved(result.data);
    });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_18rem]">
      <Card>
        <CardHeader>
          <CardTitle>{segment ? t('editTitle') : t('newTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {segment?.isSystem ? <Alert tone="info">{t('systemReadOnly')}</Alert> : null}
          <div className="grid gap-2">
            <Label htmlFor="segment-name">{t('name')}</Label>
            <Input
              id="segment-name"
              value={name}
              maxLength={SEGMENT_NAME_MAX_LENGTH}
              disabled={readOnly}
              placeholder={t('namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <SegmentBuilder
            value={tree}
            onChange={setTree}
            ids={ids}
            issues={built.ok ? [] : built.issues}
            disabled={readOnly}
          />
          {readOnly ? null : (
            <div className="flex justify-end">
              <Button onClick={save} loading={saving} disabled={!built.ok || name.trim() === ''}>
                {segment ? t('save') : t('create')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <Card aria-live="polite">
        <CardHeader>
          <CardTitle>{t('preview')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!built.ok ? (
            <p className="text-sm text-muted-foreground">{t('fixToPreview')}</p>
          ) : preview.kind === 'loading' || preview.kind === 'idle' ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner size="sm" /> {t('counting')}
            </p>
          ) : preview.kind === 'error' ? (
            <Alert tone="destructive">{preview.message}</Alert>
          ) : (
            <PreviewResult preview={preview.preview} formatCount={(n) => format.number(n)} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PreviewResult({
  preview,
  formatCount,
}: {
  readonly preview: SegmentPreviewDto;
  readonly formatCount: (count: number) => string;
}) {
  const t = useTranslations('dashboard.customers.segments.editor');
  return (
    <>
      <p className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
        <Users aria-hidden="true" className="size-5 text-muted-foreground" />
        {formatCount(preview.count)}
      </p>
      <p className="text-sm text-muted-foreground">{t('matching', { count: preview.count })}</p>
      {preview.sample.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {preview.sample.map((customer: CustomerDto) => (
            <li key={customer.id} className="truncate">
              {customer.displayName}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
