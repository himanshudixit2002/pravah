'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormField,
  FormItem,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { OtpInput } from '@pravah/ui-web/components/otp-input';
import { useTranslations } from 'next-intl';
import { TwoFactorSchema, type TwoFactorValues } from '../schemas';
import { verifyTwoFactor } from '../server/actions';
import { AuthFormMessage } from './auth-form-message';
import { useActionForm } from './use-action-form';

const FIELDS = ['code'] as const;

/** The TOTP challenge after the first factor: a full code submits itself. */
export function TwoFactorForm({ next }: { readonly next: string | null }) {
  const t = useTranslations('auth');
  const form = useZodForm({ schema: TwoFactorSchema, defaultValues: { code: '', next } });
  const { pending, submit } = useActionForm(form, FIELDS);
  const onSubmit = (values: TwoFactorValues) => submit(() => verifyTwoFactor(values));
  return (
    <Form form={form} onSubmit={onSubmit} className="gap-6">
      <FormRootMessage />
      <FormField
        control={form.control}
        name="code"
        render={({ field, fieldState }) => (
          <FormItem className="justify-items-center">
            <span aria-hidden="true" className="text-sm font-medium">
              {t('totp.codeLabel')}
            </span>
            <OtpInput
              value={field.value}
              onValueChange={field.onChange}
              onComplete={() => void form.handleSubmit(onSubmit)()}
              invalid={fieldState.invalid}
              disabled={pending}
              name={field.name}
              labels={{
                group: t('totp.codeLabel'),
                digit: (index, total) => t('verify.digit', { index, total }),
              }}
            />
            <AuthFormMessage />
          </FormItem>
        )}
      />
      <Button type="submit" fullWidth loading={pending}>
        {t('twoFactor.submit')}
      </Button>
    </Form>
  );
}
