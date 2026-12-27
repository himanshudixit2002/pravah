'use client';

import { FileUpload } from '@/components/file-upload/file-upload';
import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useId, useState, useTransition, type FormEvent } from 'react';
import { signInPathFor } from '@/lib/routing/redirect';
import { CLAIM_MAX_FILES, invoiceClaimSchema, uploadClaimSchema } from '../model/claim-schemas';
import { type SuggestionFetcher } from '../search/use-suggestions';
import { submitInvoiceClaim, submitUploadClaim } from '../server/actions';
import { BusinessPicker, type PickedBusiness } from './business-picker';
import { ClaimSuccess, FieldError, FormMessage, SignInToClaim, claimFieldErrors, useSubmitErrorMessage, type FieldErrors } from './claim-shared';
import { TurnstileWidget } from './turnstile-widget';

export interface InvoiceClaimFormProps {
  readonly mode: 'invoice' | 'upload';
  /** The claimant's calendar date (`YYYY-MM-DD`), for the date checks. */
  readonly today: string;
  readonly signedIn: boolean;
  readonly initialBusiness: PickedBusiness | null;
  /** Where sign-in brings the visitor back to (this method, this business). */
  readonly returnPath: string;
  readonly captcha: { readonly siteKey: string | null; readonly nonce?: string };
  /** Tests inject suggestions; the page uses the real endpoint. */
  readonly fetcher?: SuggestionFetcher;
}

const ACCEPTED_FILES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;

/**
 * Claim routes 2 and 3 (SPEC "Claiming vouchers with an invoice"): the business, invoice number,
 * amount and date, matched against that business's invoices; or the same details with a photo or
 * PDF of an external invoice and a CAPTCHA, for the business to review. Validated in the browser
 * with the same schema the Server Action uses.
 */
export function InvoiceClaimForm({ mode, today, signedIn, initialBusiness, returnPath, captcha, fetcher }: InvoiceClaimFormProps) {
  const t = useTranslations('public.claim');
  const locale = useLocale();
  const router = useRouter();
  const ids = useId();
  const submitMessage = useSubmitErrorMessage();
  const [business, setBusiness] = useState<PickedBusiness | null>(initialBusiness);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [amountMinor, setAmountMinor] = useState<string | null>(null);
  const [invoiceDate, setInvoiceDate] = useState('');
  const [fileIds, setFileIds] = useState<readonly string[]>([]);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const onToken = useCallback((token: string | null) => setCaptchaToken(token), []);

  const reset = () => {
    setInvoiceNumber('');
    setAmountMinor(null);
    setInvoiceDate('');
    setFileIds([]);
    setErrors({});
    setMessage(null);
    setDone(false);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    const values = {
      businessSlug: business?.slug ?? '',
      invoiceNumber,
      amountMinor: amountMinor ?? '',
      invoiceDate,
      ...(mode === 'upload' ? { fileIds: [...fileIds], captchaToken: captchaToken ?? '' } : {}),
    };
    const parsed = (mode === 'upload' ? uploadClaimSchema(today) : invoiceClaimSchema(today)).safeParse(values);
    if (!parsed.success) {
      setErrors(claimFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    startTransition(async () => {
      const base = {
        businessSlug: parsed.data.businessSlug,
        invoiceNumber: parsed.data.invoiceNumber,
        amountMinor: parsed.data.amountMinor,
        invoiceDate: parsed.data.invoiceDate,
      };
      const result =
        mode === 'upload'
          ? await submitUploadClaim({ ...base, fileIds: [...fileIds], captchaToken: captchaToken ?? '' })
          : await submitInvoiceClaim(base);
      if (result.ok) {
        setDone(true);
        return;
      }
      if (result.error.code === 'UNAUTHENTICATED') {
        router.push(signInPathFor(returnPath) as Route);
        return;
      }
      setMessage(submitMessage(result.error));
    });
  };

  if (done) return <ClaimSuccess onAnother={reset} />;

  const describedBy = (field: string) => (errors[field] ? `${ids}-${field}-error` : undefined);
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-label={t(`methods.${mode}`)}>
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-business`}>{t('fields.business')}</Label>
        <BusinessPicker
          id={`${ids}-business`}
          value={business}
          onChange={setBusiness}
          invalid={errors.businessSlug !== undefined}
          describedBy={describedBy('businessSlug')}
          fetcher={fetcher}
        />
        <FieldError id={`${ids}-businessSlug-error`} code={errors.businessSlug} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-number`}>{t('fields.invoiceNumber')}</Label>
        <Input
          id={`${ids}-number`}
          value={invoiceNumber}
          autoComplete="off"
          aria-invalid={errors.invoiceNumber !== undefined || undefined}
          aria-describedby={describedBy('invoiceNumber') ?? `${ids}-number-hint`}
          onChange={(event) => setInvoiceNumber(event.target.value)}
        />
        <p id={`${ids}-number-hint`} className="text-xs text-muted-foreground">
          {t('fields.invoiceNumberHint')}
        </p>
        <FieldError id={`${ids}-invoiceNumber-error`} code={errors.invoiceNumber} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-amount`}>{t('fields.amount')}</Label>
          <MoneyInput
            id={`${ids}-amount`}
            value={amountMinor}
            onValueChange={setAmountMinor}
            currency="INR"
            locale={locale}
            aria-invalid={errors.amountMinor !== undefined || undefined}
            aria-describedby={describedBy('amountMinor')}
          />
          <FieldError id={`${ids}-amountMinor-error`} code={errors.amountMinor} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-date`}>{t('fields.date')}</Label>
          <Input
            id={`${ids}-date`}
            type="date"
            value={invoiceDate}
            max={today}
            aria-invalid={errors.invoiceDate !== undefined || undefined}
            aria-describedby={describedBy('invoiceDate')}
            onChange={(event) => setInvoiceDate(event.target.value)}
          />
          <FieldError id={`${ids}-invoiceDate-error`} code={errors.invoiceDate} />
        </div>
      </div>
      {mode === 'upload' ? (
        <>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{t('fields.files')}</p>
            <p className="text-xs text-muted-foreground">{t('fields.filesHint')}</p>
            {signedIn ? (
              <FileUpload
                purpose="claim_upload"
                accept={ACCEPTED_FILES}
                maxFiles={CLAIM_MAX_FILES}
                onUploaded={(file) => setFileIds((current) => (current.includes(file.id) ? current : [...current, file.id]))}
              />
            ) : null}
            <FieldError id={`${ids}-fileIds-error`} code={errors.fileIds} />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{t('fields.captcha')}</p>
            <TurnstileWidget siteKey={captcha.siteKey} {...(captcha.nonce ? { nonce: captcha.nonce } : {})} locale={locale} onToken={onToken} />
            <FieldError id={`${ids}-captchaToken-error`} code={errors.captchaToken} />
          </div>
        </>
      ) : null}
      <FormMessage>{message}</FormMessage>
      {signedIn ? (
        <Button type="submit" size="lg" loading={pending} loadingLabel={t('submitting')}>
          {t('submit')}
        </Button>
      ) : (
        <SignInToClaim returnPath={returnPath} />
      )}
    </form>
  );
}
