'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@pravah/ui-web/components/button';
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
import { toast } from '@pravah/ui-web/components/toaster';
import { KeyRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { PasswordInput } from '@/features/auth/components/password-input';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { KEYED_ISSUES, useCustomerErrorTranslator } from '../../shared/form-errors';
import { ChangePasswordFormSchema, type ChangePasswordFormValues } from '../schemas';
import { changeAccountPassword } from '../server/actions';

const EMPTY: ChangePasswordFormValues = { password: '', confirmPassword: '' };

/**
 * Sets a new password through Supabase Auth on the current session. Accounts created with a phone
 * code or a magic link have none yet: the same form gives them one.
 */
export function PasswordForm() {
  const t = useTranslations('customer.settings.password');
  const translate = useCustomerErrorTranslator();
  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(ChangePasswordFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: EMPTY,
  });

  const onSubmit = async (values: ChangePasswordFormValues) => {
    const result = await changeAccountPassword(values);
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: ['password', 'confirmPassword'] });
      return;
    }
    form.reset(EMPTY);
    toast.success(t('changed'));
  };

  return (
    <Form form={form} onSubmit={onSubmit} className="max-w-md">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="password"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('new')}</FormLabel>
            <FormControl>
              <PasswordInput autoComplete="new-password" {...field} />
            </FormControl>
            <FormDescription>{t('rules')}</FormDescription>
            <FormMessage t={translate} />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="confirmPassword"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('confirm')}</FormLabel>
            <FormControl>
              <PasswordInput autoComplete="new-password" {...field} />
            </FormControl>
            <FormMessage t={translate} />
          </FormItem>
        )}
      />
      <div className="flex justify-end">
        <Button type="submit" loading={form.formState.isSubmitting} leadingIcon={<KeyRound />}>
          {t('submit')}
        </Button>
      </div>
    </Form>
  );
}
