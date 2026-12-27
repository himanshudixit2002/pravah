'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  ACCOUNT_CODE_PATTERN,
  ACCOUNT_TYPES,
  CreateAccountInputSchema,
  type AccountType,
} from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { accountLabel, selectableAccounts, type AccountOption } from '../model/account-options';
import { groupKeysFor, toGroupKey } from '../model/chart-tree';
import { createAccount, updateAccount } from '../server/actions/chart';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';
import { useGroupLabel } from './labels';

const NEW_GROUP = '__new__';
const NO_PARENT = '__none__';

const AccountFormSchema = z
  .object({
    code: CreateAccountInputSchema.shape.code.regex(ACCOUNT_CODE_PATTERN, 'ACCOUNT_CODE_INVALID'),
    name: CreateAccountInputSchema.shape.name,
    type: z.enum(ACCOUNT_TYPES),
    groupChoice: z.string(),
    newGroup: z.string().max(64),
    parentId: z.string(),
    isBank: z.boolean(),
    isCash: z.boolean(),
    isActive: z.boolean(),
    expenseCategory: z.string().regex(/^([a-z0-9][a-z0-9_]{0,55})?$/, 'CATEGORY_KEY_INVALID'),
  })
  .superRefine((values, ctx) => {
    const key = values.groupChoice === NEW_GROUP ? toGroupKey(values.newGroup) : values.groupChoice;
    if (key.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: [values.groupChoice === NEW_GROUP ? 'newGroup' : 'groupChoice'],
        message: 'GROUP_REQUIRED',
      });
    }
  });
type AccountFormValues = z.input<typeof AccountFormSchema>;

const isFormField = formFieldGuard<Path<AccountFormValues>>([
  'code',
  'name',
  'type',
  'groupChoice',
  'newGroup',
  'parentId',
  'isBank',
  'isCash',
  'isActive',
  'expenseCategory',
]);

/** Server paths of the account contracts mapped onto this form's fields. */
const mapAccountPath = (path: string) => {
  const field = financeFieldPath(path);
  if (field === 'groupKey') return 'groupChoice';
  if (field === 'systemKey') return 'expenseCategory';
  return field;
};

export interface AccountFormDialogProps {
  readonly orgSlug: string;
  readonly accounts: readonly AccountOption[];
  /** The account to edit, or null to create one. */
  readonly account: AccountOption | null;
  readonly defaultType?: AccountType;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * Creates or edits a ledger account. Code, type and role never change once created (the database
 * guards them), so editing offers the name, group, parent and active flag only; system accounts
 * keep their role and stay active.
 */
export function AccountFormDialog({
  orgSlug,
  accounts,
  account,
  defaultType = 'expense',
  open,
  onOpenChange,
}: AccountFormDialogProps) {
  const t = useTranslations('dashboard.accounting.chart.form');
  const tTypes = useTranslations('dashboard.accounting.typeSingular');
  const groupLabel = useGroupLabel();
  const tError = useFinanceErrorTranslator();
  const editing = account !== null;
  const form = useForm<AccountFormValues>({
    resolver: zodResolver(AccountFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    values: {
      code: account?.code ?? '',
      name: account?.name ?? '',
      type: account?.type ?? defaultType,
      groupChoice: account?.groupKey ?? groupKeysFor(accounts, defaultType)[0] ?? NEW_GROUP,
      newGroup: '',
      parentId: account?.parentId ?? NO_PARENT,
      isBank: account?.isBank ?? false,
      isCash: account?.isCash ?? false,
      isActive: account?.isActive ?? true,
      expenseCategory: account?.systemKey?.startsWith('expense_')
        ? account.systemKey.slice('expense_'.length)
        : '',
    },
  });
  const type = useWatch({ control: form.control, name: 'type' });
  const groupChoice = useWatch({ control: form.control, name: 'groupChoice' });
  const groups = groupKeysFor(accounts, type);
  const parents = selectableAccounts(accounts, [type]).filter(
    (candidate) => candidate.id !== account?.id,
  );

  const submit = async (values: AccountFormValues) => {
    const groupKey =
      values.groupChoice === NEW_GROUP ? toGroupKey(values.newGroup) : values.groupChoice;
    const parentId = values.parentId === NO_PARENT ? null : values.parentId;
    const result = account
      ? await updateAccount({
          orgSlug,
          input: {
            accountId: account.id,
            expectedVersion: account.version,
            name: values.name.trim(),
            groupKey,
            parentId,
            ...(account.isSystem ? {} : { isActive: values.isActive }),
          },
        })
      : await createAccount({
          orgSlug,
          input: {
            code: values.code.trim(),
            name: values.name.trim(),
            type: values.type,
            groupKey,
            parentId,
            isBank: values.type === 'asset' && values.isBank,
            isCash: values.type === 'asset' && values.isCash,
            systemKey:
              values.type === 'expense' && values.expenseCategory !== ''
                ? `expense_${values.expenseCategory}`
                : null,
          },
        });
    if (!result.ok) {
      applyActionError(
        form.setError,
        result.error,
        { fields: isFormField, mapPath: mapAccountPath },
      );
      return;
    }
    toast.success(
      editing ? t('updated', { name: result.data.name }) : t('created', { name: result.data.name }),
    );
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{editing ? t('editTitle') : t('createTitle')}</DialogTitle>
          <DialogDescription>
            {editing ? t('editDescription') : t('createDescription')}
          </DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit} className="gap-4">
          <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <FormField
              control={form.control}
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('code')}</FormLabel>
                  <FormControl>
                    <Input {...field} disabled={editing} autoComplete="off" maxLength={20} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('name')}</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" maxLength={120} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('type')}</FormLabel>
                  <SimpleSelect
                    value={field.value}
                    onValueChange={(value) => {
                      field.onChange(value);
                      form.setValue(
                        'groupChoice',
                        groupKeysFor(accounts, value as AccountType)[0] ?? NEW_GROUP,
                      );
                      form.setValue('parentId', NO_PARENT);
                    }}
                    disabled={editing}
                    aria-label={t('type')}
                    options={ACCOUNT_TYPES.map((value) => ({ value, label: tTypes(value) }))}
                  />
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="groupChoice"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('group')}</FormLabel>
                  <SimpleSelect
                    value={field.value}
                    onValueChange={field.onChange}
                    aria-label={t('group')}
                    options={[
                      ...groups.map((key) => ({ value: key, label: groupLabel(key) })),
                      { value: NEW_GROUP, label: t('newGroup') },
                    ]}
                  />
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          </div>
          {groupChoice === NEW_GROUP ? (
            <FormField
              control={form.control}
              name="newGroup"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('newGroupName')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={t('newGroupPlaceholder')} maxLength={64} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          ) : null}
          <FormField
            control={form.control}
            name="parentId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('parent')}</FormLabel>
                <SimpleSelect
                  value={field.value}
                  onValueChange={field.onChange}
                  aria-label={t('parent')}
                  options={[
                    { value: NO_PARENT, label: t('noParent') },
                    ...parents.map((candidate) => ({
                      value: candidate.id,
                      label: accountLabel(candidate),
                    })),
                  ]}
                />
                <FormDescription>{t('parentHint')}</FormDescription>
                <FormMessage t={tError} />
              </FormItem>
            )}
          />
          {type === 'asset' && !editing ? (
            <div className="flex flex-wrap gap-6">
              {(['isBank', 'isCash'] as const).map((flag) => (
                <FormField
                  key={flag}
                  control={form.control}
                  name={flag}
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center gap-2">
                      <FormControl>
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => field.onChange(checked === true)}
                        />
                      </FormControl>
                      <FormLabel className="font-normal">{t(flag)}</FormLabel>
                    </FormItem>
                  )}
                />
              ))}
            </div>
          ) : null}
          {type === 'expense' && !editing ? (
            <FormField
              control={form.control}
              name="expenseCategory"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('expenseCategory')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="rent" autoComplete="off" maxLength={56} />
                  </FormControl>
                  <FormDescription>{t('expenseCategoryHint')}</FormDescription>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          ) : null}
          {editing ? (
            <FormField
              control={form.control}
              name="isActive"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border p-3">
                  <div className="grid gap-1">
                    <FormLabel>{t('active')}</FormLabel>
                    <FormDescription>
                      {account?.isSystem ? t('systemHint') : t('activeHint')}
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={account?.isSystem}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          ) : null}
          <FormRootMessage />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {editing ? t('save') : t('create')}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
