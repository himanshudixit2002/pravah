'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { InviteDto } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { PhoneInput } from '@pravah/ui-web/components/phone-input';
import { Tabs, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError, stripPrefixes } from '@/features/company/shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '@/features/company/shared/form-errors';
import { SelectField } from '@/features/company/shared/form-fields';
import type { ActionResult } from '@/lib/actions/action-result';
import { BranchScopeField, type BranchOption } from './branch-scope-field';

const InviteFormSchema = z
  .object({
    via: z.enum(['email', 'phone']),
    email: z.string().trim(),
    phone: z.string().nullable(),
    roleId: z.string().min(1),
    branchIds: z.array(z.string()).nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.via === 'email' && !z.email().safeParse(value.email).success) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'EMAIL_INVALID' });
    }
    if (value.via === 'phone' && (value.phone === null || value.phone.length < 8)) {
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'PHONE_INVALID' });
    }
    if (value.branchIds !== null && value.branchIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['branchIds'], message: 'BRANCHES_REQUIRED' });
    }
  });
type InviteFormValues = z.infer<typeof InviteFormSchema>;

export interface InviteInput {
  readonly email?: string;
  readonly phone?: string;
  readonly roleId: string;
  readonly branchIds: string[] | null;
}

export interface InviteMemberFormProps {
  readonly roles: readonly { readonly id: string; readonly label: string }[];
  /** Preselected role (the least privileged built-in role that fits most invites). */
  readonly defaultRoleId?: string;
  readonly branches: readonly BranchOption[];
  readonly onInvite: (input: InviteInput) => Promise<ActionResult<InviteDto>>;
  readonly onDone: () => void;
  readonly onCancel?: () => void;
}

/** Invite by email or phone with a role and, optionally, a branch scope. */
export function InviteMemberForm({
  roles,
  defaultRoleId,
  branches,
  onInvite,
  onDone,
  onCancel,
}: InviteMemberFormProps) {
  const t = useTranslations('dashboard.company.team.invite');
  const tActions = useTranslations('common.actions');
  const te = useFormErrorTranslator();
  const form = useForm({
    resolver: zodResolver(InviteFormSchema, KEYED_ERRORS),
    defaultValues: {
      via: 'email',
      email: '',
      phone: null,
      roleId: defaultRoleId ?? roles[0]?.id ?? '',
      branchIds: null,
    } satisfies InviteFormValues,
    mode: 'onTouched',
  });
  const via = useWatch({ control: form.control, name: 'via' });

  const submit = async (values: InviteFormValues) => {
    const contact =
      values.via === 'email' ? { email: values.email } : { phone: values.phone ?? '' };
    const result = await onInvite({
      ...contact,
      roleId: values.roleId,
      branchIds: values.branchIds,
    });
    if (result.ok) {
      toast.success(t('sent', { contact: result.data.email ?? result.data.phone ?? '' }));
      form.reset();
      onDone();
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: stripPrefixes('input.'),
      fields: ['email', 'phone', 'roleId', 'branchIds'],
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <FormField
        control={form.control}
        name="via"
        render={({ field }) => (
          <Tabs value={field.value} onValueChange={(next) => field.onChange(next)}>
            <TabsList variant="segment" fullWidth aria-label={t('via')}>
              <TabsTrigger value="email">{t('byEmail')}</TabsTrigger>
              <TabsTrigger value="phone">{t('byPhone')}</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      />
      {via === 'email' ? (
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('email')}</FormLabel>
              <FormControl>
                <Input {...field} type="email" autoComplete="off" inputMode="email" />
              </FormControl>
              <FormMessage t={te} />
            </FormItem>
          )}
        />
      ) : (
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('phone')}</FormLabel>
              <FormControl>
                <PhoneInput
                  value={field.value}
                  onValueChange={(e164) => field.onChange(e164)}
                  onBlur={field.onBlur}
                  defaultCountry="IN"
                  countryLabel={t('countryCode')}
                />
              </FormControl>
              <FormMessage t={te} />
            </FormItem>
          )}
        />
      )}
      <SelectField<InviteFormValues>
        control={form.control}
        name="roleId"
        label={t('role')}
        options={roles.map((role) => ({ value: role.id, label: role.label }))}
      />
      <FormField
        control={form.control}
        name="branchIds"
        render={({ field, fieldState }) => (
          <FormItem>
            <BranchScopeField
              branches={branches}
              value={field.value}
              onChange={(next) => field.onChange(next)}
              invalid={fieldState.invalid}
            />
            <FormMessage t={te} />
          </FormItem>
        )}
      />
      <p className="text-sm text-muted-foreground">{t('expiry')}</p>
      <FormRootMessage />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            {tActions('cancel')}
          </Button>
        ) : null}
        <Button type="submit" loading={form.formState.isSubmitting}>
          {t('send')}
        </Button>
      </div>
    </Form>
  );
}
