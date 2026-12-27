'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CreateCustomRoleInputSchema, type RoleDto } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { Form, FormRootMessage } from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS } from '@/features/company/shared/form-errors';
import { TextareaField, TextField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import {
  roleKeyFromName,
  toPermissionList,
  toggleGroup,
  togglePermission,
  type PermissionGroup,
} from '../permission-groups';
import { PermissionGroupSection } from './permission-group-section';

const RoleFormSchema = z.object({
  name: z.string().trim().min(2).max(60),
  key: z
    .string()
    .trim()
    .toLowerCase()
    .refine((value) => CreateCustomRoleInputSchema.shape.key.safeParse(value).success, {
      message: 'ROLE_KEY_INVALID',
    }),
  description: z.string().trim().max(300),
  permissions: z.array(z.string()).min(1, { message: 'PERMISSIONS_REQUIRED' }),
});
type RoleFormValues = z.infer<typeof RoleFormSchema>;

export interface RoleTemplate {
  readonly key: string;
  readonly name: string;
  readonly permissions: readonly string[];
}

export interface RoleBuilderValues {
  readonly key: string;
  readonly name: string;
  readonly description: string | null;
  readonly permissions: readonly string[];
}

export interface RoleBuilderProps {
  readonly groups: readonly PermissionGroup[];
  /** What the author holds; a custom role can only contain these (`'*'` for owners). */
  readonly granted: '*' | readonly string[];
  /** Built-in roles to copy permissions from. */
  readonly templates: readonly RoleTemplate[];
  /** Present when editing: the key is fixed once a role exists. */
  readonly initial?: RoleBuilderValues;
  readonly onSubmit: (values: RoleBuilderValues) => Promise<ActionResult<RoleDto>>;
  readonly onSaved: (role: RoleDto) => void;
  readonly onCancel: () => void;
}

const NO_TEMPLATE = 'none';

/**
 * The custom role editor: name, key and description, then every permission of the catalog grouped
 * by area with whole-area toggles, a search box and "start from a built-in role". Permissions the
 * author does not hold are shown but cannot be granted.
 */
export function RoleBuilder({
  groups,
  granted,
  templates,
  initial,
  onSubmit,
  onSaved,
  onCancel,
}: RoleBuilderProps) {
  const t = useTranslations('dashboard.company.roles.builder');
  const tActions = useTranslations('common.actions');
  const [query, setQuery] = useState('');
  const [keyEdited, setKeyEdited] = useState(initial !== undefined);
  const grantedSet = useMemo(() => (granted === '*' ? '*' : new Set(granted)), [granted]);
  const form = useForm({
    resolver: zodResolver(RoleFormSchema, KEYED_ERRORS),
    defaultValues: {
      name: initial?.name ?? '',
      key: initial?.key ?? '',
      description: initial?.description ?? '',
      permissions: [...(initial?.permissions ?? [])],
    },
    mode: 'onTouched',
  });
  const permissions = useWatch({ control: form.control, name: 'permissions' });
  const selected = useMemo(() => new Set(permissions), [permissions]);

  const setSelected = (next: ReadonlySet<string>) =>
    form.setValue('permissions', toPermissionList(next), {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });

  const visibleGroups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((group) => ({
        ...group,
        permissions: group.permissions.filter(
          (permission) =>
            permission.label.toLowerCase().includes(needle) ||
            permission.key.includes(needle) ||
            group.label.toLowerCase().includes(needle),
        ),
      }))
      .filter((group) => group.permissions.length > 0);
  }, [groups, query]);

  const applyTemplate = (templateKey: string) => {
    const template = templates.find((candidate) => candidate.key === templateKey);
    if (!template) return;
    const allKeys = groups.flatMap((group) => group.permissions.map((permission) => permission.key));
    const wanted = template.permissions.includes('*') ? allKeys : template.permissions;
    setSelected(
      new Set(wanted.filter((key) => grantedSet === '*' || grantedSet.has(key))),
    );
  };

  const submit = async (values: RoleFormValues) => {
    const result = await onSubmit({
      key: values.key,
      name: values.name,
      description: values.description === '' ? null : values.description,
      permissions: values.permissions,
    });
    if (result.ok) {
      toast.success(initial ? t('updated') : t('created'));
      onSaved(result.data);
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.'),
      fields: ['name', 'key', 'description', 'permissions'],
    });
  };

  return (
    <Form form={form} onSubmit={submit} className="grid gap-6 lg:grid-cols-[22rem_1fr] lg:items-start">
      <Card className="lg:sticky lg:top-20">
        <CardHeader>
          <CardTitle className="text-lg">{t('detailsTitle')}</CardTitle>
          <CardDescription>{t('detailsDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <TextField<RoleFormValues>
            control={form.control}
            name="name"
            label={t('name')}
            maxLength={60}
            onInput={(event) => {
              if (!keyEdited) {
                form.setValue('key', roleKeyFromName(event.currentTarget.value), {
                  shouldDirty: true,
                });
              }
            }}
          />
          <TextField<RoleFormValues>
            control={form.control}
            name="key"
            label={t('key')}
            description={initial ? t('keyFixed') : t('keyHint')}
            readOnly={initial !== undefined}
            spellCheck={false}
            maxLength={40}
            className="font-mono"
            onInput={() => setKeyEdited(true)}
          />
          <TextareaField<RoleFormValues>
            control={form.control}
            name="description"
            label={t('description')}
            rows={3}
            maxLength={300}
          />
          {templates.length > 0 ? (
            <div className="grid gap-2">
              <span className="text-sm font-medium" id="role-template-label">
                {t('startFrom')}
              </span>
              <SimpleSelect
                aria-labelledby="role-template-label"
                value={NO_TEMPLATE}
                onValueChange={applyTemplate}
                options={[
                  { value: NO_TEMPLATE, label: t('startFromNone') },
                  ...templates.map((template) => ({ value: template.key, label: template.name })),
                ]}
              />
            </div>
          ) : null}
          <FormRootMessage />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              {tActions('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {initial ? tActions('save') : t('create')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <CardTitle className="text-lg">{t('permissionsTitle')}</CardTitle>
              <CardDescription>
                {t('permissionsCount', { count: selected.size })}
              </CardDescription>
            </div>
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('search')}
              aria-label={t('search')}
              prefix={<Search aria-hidden="true" className="size-4" />}
              wrapperClassName="sm:max-w-xs"
            />
          </div>
          {form.formState.errors.permissions?.message ? (
            <PermissionsError code={form.formState.errors.permissions.message} />
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-4">
          {visibleGroups.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('noMatches')}</p>
          ) : (
            visibleGroups.map((group) => (
              <PermissionGroupSection
                key={group.key}
                group={group}
                selected={selected}
                granted={grantedSet}
                onToggleGroup={() => setSelected(toggleGroup(selected, group, grantedSet))}
                onTogglePermission={(key) => setSelected(togglePermission(selected, key))}
              />
            ))
          )}
        </CardContent>
      </Card>
    </Form>
  );
}

/** "Choose at least one permission", or a server message that arrived translated. */
function PermissionsError({ code }: { readonly code: string }) {
  const t = useTranslations('dashboard.company.validation');
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {code === 'PERMISSIONS_REQUIRED' ? t('PERMISSIONS_REQUIRED') : code}
    </p>
  );
}
