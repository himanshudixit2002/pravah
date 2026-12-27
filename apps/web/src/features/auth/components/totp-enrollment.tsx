'use client';

import { type TotpEnrollmentDto } from '@pravah/identity-access';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormField,
  FormItem,
  FormRootMessage,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { OtpInput } from '@pravah/ui-web/components/otp-input';
import { QrCodeImage } from '@pravah/ui-web/components/qr-code-image';
import { toast } from '@pravah/ui-web/components/toaster';
import { Copy, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { qrCodeDataUrl } from '../lib/qr-code';
import { ConfirmTotpEnrollmentSchema, type ConfirmTotpEnrollmentValues } from '../schemas';
import { confirmTotpEnrollment, startTotpEnrollment } from '../server/actions';
import { AuthAlert } from './auth-alert';
import { AuthFormMessage } from './auth-form-message';
import { useActionForm } from './use-action-form';

const FIELDS = ['code'] as const;

function ConfirmStep({
  enrollment,
  onConfirmed,
}: {
  readonly enrollment: TotpEnrollmentDto;
  readonly onConfirmed: (factorId: string) => void;
}) {
  const t = useTranslations('auth');
  const form = useZodForm({
    schema: ConfirmTotpEnrollmentSchema,
    defaultValues: { factorId: enrollment.factorId, code: '' },
  });
  const { pending, submit } = useActionForm(form, FIELDS);
  const onSubmit = (values: ConfirmTotpEnrollmentValues) =>
    submit(
      () => confirmTotpEnrollment(values),
      (data) => onConfirmed(data.factorId),
    );
  const copySecret = async () => {
    await navigator.clipboard.writeText(enrollment.secret);
    toast.success(t('totp.copied'));
  };
  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">{t('totp.scan')}</p>
      <QrCodeImage
        src={qrCodeDataUrl(enrollment.qrCodeSvg)}
        alt={t('totp.qrAlt')}
        size={176}
        className="justify-self-center"
      />
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">{t('totp.secretLabel')}</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-md bg-muted px-3 py-2 font-mono text-sm break-all">
            {enrollment.secret}
          </code>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void copySecret()}
            aria-label={t('totp.copySecret')}
          >
            <Copy aria-hidden="true" />
          </Button>
        </div>
      </div>
      <Form form={form} onSubmit={onSubmit}>
        <FormRootMessage />
        <FormField
          control={form.control}
          name="code"
          render={({ field, fieldState }) => (
            <FormItem>
              <span aria-hidden="true" className="text-sm font-medium">
                {t('totp.codeLabel')}
              </span>
              <OtpInput
                value={field.value}
                onValueChange={field.onChange}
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
        <Button type="submit" loading={pending} leadingIcon={<ShieldCheck />}>
          {t('totp.confirm')}
        </Button>
      </Form>
    </div>
  );
}

export interface TotpEnrollmentProps {
  /** Called once the first code verified: refresh the factor list, show the new state. */
  readonly onEnabled?: (factorId: string) => void;
}

/**
 * Two-step verification enrolment for the account security settings: start, scan the QR code
 * (or type the key), confirm with the first code. Secrets stay on screen only.
 */
export function TotpEnrollment({ onEnabled }: TotpEnrollmentProps) {
  const t = useTranslations('auth.totp');
  const [enrollment, setEnrollment] = useState<TotpEnrollmentDto | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();

  const start = () => {
    setError(null);
    startTransition(async () => {
      const result = await startTotpEnrollment({ friendlyName: t('factorName') });
      if (result.ok) setEnrollment(result.data);
      else setError(result.error.message);
    });
  };

  return (
    <section className="grid gap-4" aria-labelledby="totp-enrollment-title">
      <div className="grid gap-1">
        <h2 id="totp-enrollment-title" className="font-display text-lg font-semibold">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      {enabled ? (
        <AuthAlert tone="success" className="mb-0">
          {t('enabled')}
        </AuthAlert>
      ) : enrollment ? (
        <ConfirmStep
          enrollment={enrollment}
          onConfirmed={(factorId) => {
            setEnabled(true);
            setEnrollment(null);
            onEnabled?.(factorId);
          }}
        />
      ) : (
        <div className="grid justify-items-start gap-2">
          {error ? (
            <AuthAlert tone="error" className="mb-0">
              {error}
            </AuthAlert>
          ) : null}
          <Button type="button" onClick={start} loading={starting} leadingIcon={<ShieldCheck />}>
            {t('start')}
          </Button>
        </div>
      )}
    </section>
  );
}
