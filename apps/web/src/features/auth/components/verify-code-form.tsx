'use client';

import { systemClock, type Clock } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormField,
  FormItem,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { OtpInput } from '@pravah/ui-web/components/otp-input';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { RESEND_COOLDOWN_SECONDS, cooldownRemaining } from '../lib/cooldown';
import { AUTH_ROUTES } from '../lib/destinations';
import { type PendingVerification } from '../lib/pending-verification';
import { VerifyCodeSchema, type VerifyCodeValues } from '../schemas';
import { resendCode, verifyCode } from '../server/actions';
import { AuthAlert } from './auth-alert';
import { AuthFormMessage } from './auth-form-message';
import { useActionForm } from './use-action-form';
import { useNow } from './use-now';

const FIELDS = ['code'] as const;

export interface VerifyCodeFormProps {
  readonly channel: PendingVerification['channel'];
  readonly purpose: PendingVerification['purpose'];
  /** When the last code went out (epoch ms), for the resend countdown. */
  readonly sentAt: number;
  /** Tests pass a `FixedClock`. */
  readonly clock?: Clock;
}

/** Six boxes for the code (pasting works; a full code submits itself) and a resend countdown. */
export function VerifyCodeForm({
  channel,
  purpose,
  sentAt,
  clock = systemClock,
}: VerifyCodeFormProps) {
  const t = useTranslations('auth.verify');
  const form = useZodForm({ schema: VerifyCodeSchema, defaultValues: { code: '' } });
  const { pending, submit } = useActionForm(form, FIELDS);
  const [lastSentAt, setLastSentAt] = useState(sentAt);
  const [resent, setResent] = useState(false);
  const [resending, startResend] = useTransition();
  const now = useNow(clock);
  const waitSeconds = now === null ? RESEND_COOLDOWN_SECONDS : cooldownRemaining(lastSentAt, now);

  const onSubmit = (values: VerifyCodeValues) => submit(() => verifyCode(values));

  const resend = () => {
    setResent(false);
    form.clearErrors();
    startResend(async () => {
      const result = await resendCode({});
      if (result.ok) {
        setLastSentAt(result.data.sentAt);
        setResent(true);
        form.resetField('code');
      } else {
        form.setError('root', { type: result.error.code, message: result.error.message });
      }
    });
  };

  const changeTarget = `${purpose === 'sign-up' ? AUTH_ROUTES.signUp : AUTH_ROUTES.signIn}?method=${
    channel === 'sms' ? 'phone' : 'emailLink'
  }`;

  return (
    <Form form={form} onSubmit={onSubmit} className="gap-6">
      {resent ? (
        <AuthAlert tone="success" className="mb-0">
          {t('resent')}
        </AuthAlert>
      ) : null}
      <FormRootMessage />
      <FormField
        control={form.control}
        name="code"
        render={({ field, fieldState }) => (
          <FormItem className="justify-items-center">
            <span aria-hidden="true" className="text-sm font-medium">
              {t('codeLabel')}
            </span>
            <OtpInput
              value={field.value}
              onValueChange={field.onChange}
              onComplete={() => void form.handleSubmit(onSubmit)()}
              invalid={fieldState.invalid}
              disabled={pending}
              name={field.name}
              labels={{
                group: t('codeLabel'),
                digit: (index, total) => t('digit', { index, total }),
              }}
            />
            <AuthFormMessage />
          </FormItem>
        )}
      />
      <Button type="submit" fullWidth loading={pending}>
        {t('submit')}
      </Button>
      <div className="flex flex-col items-center gap-2 text-sm">
        <Button
          type="button"
          variant="link"
          onClick={resend}
          disabled={waitSeconds > 0 || resending}
          loading={resending}
        >
          {waitSeconds > 0 ? t('resendIn', { seconds: waitSeconds }) : t('resend')}
        </Button>
        <Link
          href={changeTarget as Route}
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {t('changeTarget')}
        </Link>
      </div>
    </Form>
  );
}
