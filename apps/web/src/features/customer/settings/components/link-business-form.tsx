'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type LinkVerificationDto } from '@pravah/customers';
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
import { Input } from '@pravah/ui-web/components/input';
import { OtpInput } from '@pravah/ui-web/components/otp-input';
import { toast } from '@pravah/ui-web/components/toaster';
import { ArrowLeft, Link2, Send } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { KEYED_ISSUES, useCustomerErrorTranslator } from '../../shared/form-errors';
import {
  LinkCodeFormSchema,
  LinkContactFormSchema,
  type LinkCodeFormValues,
  type LinkContactFormValues,
} from '../schemas';
import { confirmBusinessLink, startBusinessLink } from '../server/actions';

interface Pending {
  readonly contact: string;
  readonly verification: LinkVerificationDto;
}

/** Attempts left on the code, counting the wrong tries made in this browser. */
export function attemptsLeft(verification: LinkVerificationDto, wrongTries: number): number {
  return Math.max(0, verification.maxAttempts - verification.attempts - wrongTries);
}

function ContactStep({ onSent }: { readonly onSent: (pending: Pending) => void }) {
  const t = useTranslations('customer.settings.link');
  const translate = useCustomerErrorTranslator();
  const form = useForm<LinkContactFormValues>({
    resolver: zodResolver(LinkContactFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: { contact: '' },
  });
  const onSubmit = async ({ contact }: LinkContactFormValues) => {
    const result = await startBusinessLink({ contact });
    if (!result.ok) {
      applyActionError(form.setError, result.error, { fields: ['contact'] });
      return;
    }
    onSent({ contact, verification: result.data });
  };
  return (
    <Form form={form} onSubmit={onSubmit}>
      <FormRootMessage />
      <FormField
        control={form.control}
        name="contact"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('contact')}</FormLabel>
            <FormControl>
              <Input autoComplete="tel" placeholder={t('contactPlaceholder')} {...field} />
            </FormControl>
            <FormDescription>{t('contactHint')}</FormDescription>
            <FormMessage t={translate} />
          </FormItem>
        )}
      />
      <Button
        type="submit"
        className="justify-self-start"
        loading={form.formState.isSubmitting}
        leadingIcon={<Send />}
      >
        {t('sendCode')}
      </Button>
    </Form>
  );
}

function CodeStep({
  pending,
  onResent,
  onBack,
  onLinked,
}: {
  readonly pending: Pending;
  readonly onResent: (pending: Pending) => void;
  readonly onBack: () => void;
  readonly onLinked: (count: number) => void;
}) {
  const t = useTranslations('customer.settings.link');
  const translate = useCustomerErrorTranslator();
  const [wrongTries, setWrongTries] = useState(0);
  const [resending, setResending] = useState(false);
  const form = useForm<LinkCodeFormValues>({
    resolver: zodResolver(LinkCodeFormSchema, KEYED_ISSUES),
    mode: 'onSubmit',
    defaultValues: { otp: '' },
  });
  const left = attemptsLeft(pending.verification, wrongTries);

  const onSubmit = async ({ otp }: LinkCodeFormValues) => {
    const result = await confirmBusinessLink({ verificationId: pending.verification.id, otp });
    if (!result.ok) {
      if (result.error.code === 'LINK_OTP_INVALID') setWrongTries((tries) => tries + 1);
      applyActionError(form.setError, result.error, { fields: ['otp'] });
      form.setValue('otp', '');
      return;
    }
    onLinked(result.data.linked.length);
  };

  const resend = async () => {
    setResending(true);
    const result = await startBusinessLink({ contact: pending.contact });
    setResending(false);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    setWrongTries(0);
    form.reset({ otp: '' });
    onResent({ contact: pending.contact, verification: result.data });
    toast.success(t('codeResent'));
  };

  return (
    <Form form={form} onSubmit={onSubmit}>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('codeSent', { contact: pending.verification.contactMasked })}
      </p>
      <FormRootMessage />
      <FormField
        control={form.control}
        name="otp"
        render={({ field, fieldState }) => (
          <FormItem>
            <span aria-hidden="true" className="text-sm font-medium">
              {t('code')}
            </span>
            <OtpInput
              value={field.value}
              onValueChange={field.onChange}
              onComplete={() => void form.handleSubmit(onSubmit)()}
              invalid={fieldState.invalid}
              disabled={form.formState.isSubmitting || left === 0}
              name={field.name}
              labels={{
                group: t('code'),
                digit: (index, total) => t('digit', { index, total }),
              }}
            />
            <FormMessage t={translate} />
            <p className="text-xs text-muted-foreground">{t('attemptsLeft', { count: left })}</p>
          </FormItem>
        )}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          loading={form.formState.isSubmitting}
          disabled={left === 0}
          leadingIcon={<Link2 />}
        >
          {t('confirm')}
        </Button>
        <Button type="button" variant="outline" loading={resending} onClick={() => void resend()}>
          {t('resend')}
        </Button>
        <Button type="button" variant="ghost" leadingIcon={<ArrowLeft />} onClick={onBack}>
          {t('changeContact')}
        </Button>
      </div>
    </Form>
  );
}

/**
 * "A business has my number": the customer types the phone or email a business recorded, gets a
 * one-time code there and confirms it. Every business holding that contact is then linked, and
 * their invoices and orders appear in Purchases. Nothing is revealed before the code is confirmed.
 */
export function LinkBusinessForm() {
  const t = useTranslations('customer.settings.link');
  const [pending, setPending] = useState<Pending | null>(null);
  return pending ? (
    <CodeStep
      pending={pending}
      onResent={setPending}
      onBack={() => setPending(null)}
      onLinked={(count) => {
        setPending(null);
        toast.success(t('linked', { count }));
      }}
    />
  ) : (
    <ContactStep onSent={setPending} />
  );
}
