'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  CATEGORY_ICON_PATTERN,
  CATEGORY_KEY_PATTERN,
  UpsertCategoryInputSchema,
  type CategoryNodeDto,
} from '@pravah/platform-admin';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Form, FormRootMessage } from '@pravah/ui-web/components/form';
import { toast } from '@pravah/ui-web/components/toaster';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { categoryRows, findNode, parentChoices } from '../model/category-tree';
import { upsertCategory } from '../server/actions/categories';
import { applyAdminActionError } from '../shared/apply-action-error';
import { SelectField, SwitchField, TextField } from '../shared/fields';
import { KEYED_ERRORS } from '../shared/form-errors';
import { useResolveActionError } from '../shared/use-admin-action';

const TOP_LEVEL = '__top__';

/** The module's upsert contract with translation keys on the two pattern rules. */
const CategoryFormSchema = UpsertCategoryInputSchema.extend({
  key: z.string().regex(CATEGORY_KEY_PATTERN, 'CATEGORY_KEY_INVALID'),
  icon: z.string().regex(CATEGORY_ICON_PATTERN, 'ICON_INVALID').nullable(),
});
type CategoryFormValues = z.input<typeof CategoryFormSchema>;
type CategoryFormOutput = z.output<typeof CategoryFormSchema>;

const FIELDS = ['key', 'parentKey', 'nameEn', 'nameHi', 'icon', 'isActive'] as const;

/** What the dialog edits: a new category (optionally under a parent) or an existing one. */
export type CategoryDialogTarget =
  | { readonly mode: 'create'; readonly parentKey: string | null }
  | { readonly mode: 'edit'; readonly key: string };

function childrenOf(nodes: readonly CategoryNodeDto[], parentKey: string | null) {
  return parentKey === null ? nodes : (findNode(nodes, parentKey)?.children ?? []);
}

/**
 * Creates or edits one category. Keys are fixed once created; the parent list only offers places
 * that keep the tree acyclic and within three levels (the module checks again). A category moved
 * to another parent goes to the end of its new siblings.
 */
export function CategoryDialog({
  nodes,
  target,
  onClose,
}: {
  readonly nodes: readonly CategoryNodeDto[];
  readonly target: CategoryDialogTarget | null;
  readonly onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {target ? <CategoryDialogBody nodes={nodes} target={target} onClose={onClose} /> : null}
    </Dialog>
  );
}

function CategoryDialogBody({
  nodes,
  target,
  onClose,
}: {
  readonly nodes: readonly CategoryNodeDto[];
  readonly target: CategoryDialogTarget;
  readonly onClose: () => void;
}) {
  const t = useTranslations('admin.categories.dialog');
  const tActions = useTranslations('common.actions');
  const locale = useLocale();
  const resolve = useResolveActionError();
  const editing = target.mode === 'edit' ? findNode(nodes, target.key) : undefined;
  const nameOf = (node: Pick<CategoryNodeDto, 'nameEn' | 'nameHi'>) =>
    locale.startsWith('hi') ? node.nameHi : node.nameEn;
  const initialParent = editing
    ? (categoryRows(nodes).find((row) => row.node.key === editing.key)?.parentKey ?? null)
    : target.mode === 'create'
      ? target.parentKey
      : null;

  const defaults: CategoryFormValues = editing
    ? {
        key: editing.key,
        parentKey: initialParent,
        nameEn: editing.nameEn,
        nameHi: editing.nameHi,
        icon: editing.icon,
        sortOrder: editing.sortOrder,
        isActive: editing.isActive,
        expectedVersion: editing.version,
      }
    : {
        key: '',
        parentKey: initialParent,
        nameEn: '',
        nameHi: '',
        icon: null,
        sortOrder: childrenOf(nodes, initialParent).length,
        isActive: true,
        expectedVersion: null,
      };
  const form = useForm<CategoryFormValues, unknown, CategoryFormOutput>({
    resolver: zodResolver(CategoryFormSchema, KEYED_ERRORS),
    defaultValues: defaults,
    mode: 'onTouched',
  });

  const parentOptions = [
    { value: TOP_LEVEL, label: t('topLevel') },
    ...parentChoices(nodes, editing?.key ?? null).map((row) => ({
      value: row.node.key,
      label: `${'— '.repeat(row.depth - 1)}${nameOf(row.node)}`,
    })),
  ];

  const submit = async (values: CategoryFormOutput) => {
    const moved = editing !== undefined && values.parentKey !== initialParent;
    const sortOrder = moved ? childrenOf(nodes, values.parentKey).length : values.sortOrder;
    const result = await upsertCategory({ ...values, sortOrder });
    if (!result.ok) {
      applyAdminActionError(form.setError, resolve(result.error), { fields: FIELDS });
      return;
    }
    toast.success(
      editing
        ? t('updated', { name: nameOf(result.data) })
        : t('created', { name: nameOf(result.data) }),
    );
    onClose();
  };

  const parent = initialParent === null ? undefined : findNode(nodes, initialParent);
  const title = editing
    ? t('editTitle', { name: nameOf(editing) })
    : parent
      ? t('createChildTitle', { parent: nameOf(parent) })
      : t('createTitle');

  return (
    <DialogContent closeLabel={tActions('close')}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t('keyHint')}</DialogDescription>
      </DialogHeader>
      <Form form={form} onSubmit={submit}>
        <TextField<CategoryFormValues>
          control={form.control}
          name="key"
          label={t('key')}
          disabled={editing !== undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          className="font-mono"
        />
        <SelectField<CategoryFormValues>
          control={form.control}
          name="parentKey"
          label={t('parent')}
          options={parentOptions}
          nullValue={TOP_LEVEL}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField<CategoryFormValues>
            control={form.control}
            name="nameEn"
            label={t('nameEn')}
            maxLength={80}
          />
          <TextField<CategoryFormValues>
            control={form.control}
            name="nameHi"
            label={t('nameHi')}
            maxLength={80}
            lang="hi"
          />
        </div>
        <TextField<CategoryFormValues>
          control={form.control}
          name="icon"
          label={t('icon')}
          description={t('iconHint')}
          autoComplete="off"
          spellCheck={false}
          maxLength={40}
          emptyAsNull
        />
        <SwitchField<CategoryFormValues>
          control={form.control}
          name="isActive"
          label={t('isActive')}
          description={t('isActiveHint')}
        />
        <FormRootMessage />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {tActions('cancel')}
          </Button>
          <Button type="submit" loading={form.formState.isSubmitting}>
            {t('save')}
          </Button>
        </DialogFooter>
      </Form>
    </DialogContent>
  );
}
