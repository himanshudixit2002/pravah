'use client';

import { CATEGORY_NAME_MAX_LENGTH } from '@pravah/catalog';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import {
  createCategoryAction,
  deleteCategoryAction,
  updateCategoryAction,
} from '../server/category-actions';
import { RootError } from '../shared/root-error';
import { useErrorText } from '../shared/use-error-text';
import { checkMove, subtreeIds, type CategoryOption } from './category-tree';

const NameSchema = z.object({ name: z.string().trim().min(1).max(CATEGORY_NAME_MAX_LENGTH) });

export type CategoryDialogState =
  | { readonly kind: 'create'; readonly parent: CategoryOption | null }
  | { readonly kind: 'rename'; readonly category: CategoryOption }
  | { readonly kind: 'move'; readonly category: CategoryOption }
  | { readonly kind: 'delete'; readonly category: CategoryOption };

interface DialogProps {
  readonly orgSlug: string;
  readonly categories: readonly CategoryOption[];
  readonly state: CategoryDialogState | null;
  readonly onClose: () => void;
  readonly onMove: (category: CategoryOption, newParentId: string | null) => void;
}

/** Create, rename, move and delete dialogs of the category tree (one open at a time). */
export function CategoryDialogs({ orgSlug, categories, state, onClose, onMove }: DialogProps) {
  return (
    <>
      <NameDialog orgSlug={orgSlug} state={state} onClose={onClose} />
      <MoveDialog categories={categories} state={state} onClose={onClose} onMove={onMove} />
      <DeleteDialog orgSlug={orgSlug} categories={categories} state={state} onClose={onClose} />
    </>
  );
}

function NameDialog({
  orgSlug,
  state,
  onClose,
}: Pick<DialogProps, 'orgSlug' | 'state' | 'onClose'>) {
  const t = useTranslations('dashboard.catalog.categories');
  const errorText = useErrorText();
  const open = state?.kind === 'create' || state?.kind === 'rename';
  const initial = state?.kind === 'rename' ? state.category.name : '';
  const form = useZodForm({ schema: NameSchema, values: { name: initial } });

  const submit = async ({ name }: { name: string }) => {
    if (!state) return;
    const result =
      state.kind === 'rename'
        ? await updateCategoryAction({
            orgSlug,
            categoryId: state.category.id,
            expectedVersion: state.category.version,
            name,
          })
        : state.kind === 'create'
          ? await createCategoryAction({ orgSlug, name, parentId: state.parent?.id ?? null })
          : null;
    if (result === null) return;
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: ['name'] });
      return;
    }
    toast.success(state.kind === 'rename' ? t('renamed') : t('created', { name }));
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>
            {state?.kind === 'rename'
              ? t('renameTitle')
              : state?.kind === 'create' && state.parent
                ? t('createChildTitle', { parent: state.parent.name })
                : t('createTitle')}
          </DialogTitle>
          <DialogDescription>{t('nameHint')}</DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit} className="gap-4">
          <FormField
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('name')}</FormLabel>
                <FormControl>
                  <Input {...field} maxLength={CATEGORY_NAME_MAX_LENGTH} autoComplete="off" />
                </FormControl>
                <FormMessage t={errorText} />
              </FormItem>
            )}
          />
          <RootError errorText={errorText} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {state?.kind === 'rename' ? t('save') : t('create')}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

const ROOT = '__root';

function MoveDialog({
  categories,
  state,
  onClose,
  onMove,
}: Pick<DialogProps, 'categories' | 'state' | 'onClose' | 'onMove'>) {
  const t = useTranslations('dashboard.catalog.categories');
  const category = state?.kind === 'move' ? state.category : null;
  const [target, setTarget] = useState<string | null>(null);
  const options = category
    ? [
        { value: ROOT, label: t('topLevel') },
        ...categories
          .filter((candidate) => checkMove(categories, category.id, candidate.id) !== 'cycle')
          .filter((candidate) => candidate.id !== category.parentId)
          .map((candidate) => ({
            value: candidate.id,
            label: candidate.trail,
            disabled: checkMove(categories, category.id, candidate.id) === 'too-deep',
          })),
      ]
    : [];
  const choice = target;
  return (
    <Dialog
      open={category !== null}
      onOpenChange={(next) => {
        if (!next) {
          setTarget(null);
          onClose();
        }
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('moveTitle', { name: category?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('moveHint')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="move-target">{t('newParent')}</Label>
          <Combobox
            id="move-target"
            options={options}
            value={choice}
            onValueChange={setTarget}
            labels={{ placeholder: t('chooseParent'), searchPlaceholder: t('search'), empty: t('noParents') }}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            disabled={choice === null || category === null}
            onClick={() => {
              if (category === null || choice === null) return;
              onMove(category, choice === ROOT ? null : choice);
              setTarget(null);
              onClose();
            }}
          >
            {t('move')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const UNCATEGORISED = '__none';

function DeleteDialog({
  orgSlug,
  categories,
  state,
  onClose,
}: Pick<DialogProps, 'orgSlug' | 'categories' | 'state' | 'onClose'>) {
  const t = useTranslations('dashboard.catalog.categories');
  const category = state?.kind === 'delete' ? state.category : null;
  const [reassignTo, setReassignTo] = useState<string>(UNCATEGORISED);
  const [pending, startTransition] = useTransition();
  const doomed = category ? subtreeIds(categories, category.id) : new Set<string>();
  const options = [
    { value: UNCATEGORISED, label: t('leaveUncategorised') },
    ...categories
      .filter((candidate) => !doomed.has(candidate.id))
      .map((candidate) => ({ value: candidate.id, label: candidate.trail })),
  ];
  const remove = () => {
    if (!category) return;
    startTransition(async () => {
      const result = await deleteCategoryAction({
        orgSlug,
        categoryId: category.id,
        reassignTo: reassignTo === UNCATEGORISED ? null : reassignTo,
      });
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      toast.success(
        t('deleted', {
          categories: result.data.deletedCategories,
          products: result.data.reassignedProducts,
        }),
      );
      setReassignTo(UNCATEGORISED);
      onClose();
    });
  };
  return (
    <Dialog open={category !== null} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('deleteTitle', { name: category?.name ?? '' })}</DialogTitle>
          <DialogDescription>
            {doomed.size > 1 ? t('deleteSubtree', { count: doomed.size - 1 }) : t('deleteHint')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reassign-target">{t('moveProductsTo')}</Label>
          <Combobox
            id="reassign-target"
            options={options}
            value={reassignTo}
            onValueChange={(value) => setReassignTo(value ?? UNCATEGORISED)}
            labels={{ searchPlaceholder: t('search'), empty: t('noParents') }}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="button" variant="destructive" loading={pending} onClick={remove}>
            {t('delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
