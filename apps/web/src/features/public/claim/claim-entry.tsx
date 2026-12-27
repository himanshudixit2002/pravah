'use client';

import { cn } from '@/lib/cn';
import { FileUp, QrCode, ReceiptText } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { CLAIM_METHODS, type ClaimMethod } from '../model/claim-schemas';
import { PUBLIC_PATHS } from '../model/paths';
import { type PickedBusiness } from './business-picker';
import { InvoiceClaimForm } from './invoice-claim-form';
import { QrClaim } from './qr-claim';

const ICONS: Record<ClaimMethod, typeof QrCode> = { qr: QrCode, invoice: ReceiptText, upload: FileUp };

/** `/claim?method=invoice&business=chai-point`: the URL that brings a visitor back to this state. */
export function claimHref(method: ClaimMethod, business: PickedBusiness | null): string {
  const params = new URLSearchParams({ method });
  if (business) params.set('business', business.slug);
  return `${PUBLIC_PATHS.claim}?${params.toString()}`;
}

export interface ClaimEntryProps {
  readonly initialMethod: ClaimMethod;
  readonly initialBusiness: PickedBusiness | null;
  readonly signedIn: boolean;
  readonly today: string;
  readonly captcha: { readonly siteKey: string | null; readonly nonce?: string };
}

/**
 * The public claim entry (SPEC: three ways to claim). The chosen method lives in the URL, so
 * signing in returns the visitor to the same form.
 */
export function ClaimEntry({ initialMethod, initialBusiness, signedIn, today, captcha }: ClaimEntryProps) {
  const t = useTranslations('public.claim');
  const router = useRouter();
  const [method, setMethod] = useState<ClaimMethod>(initialMethod);
  const returnPath = claimHref(method, initialBusiness);

  const choose = (next: ClaimMethod) => {
    setMethod(next);
    router.replace(claimHref(next, initialBusiness) as Route, { scroll: false });
  };

  return (
    <div className="space-y-8">
      <div role="radiogroup" aria-label={t('methods.label')} className="grid gap-3 sm:grid-cols-3">
        {CLAIM_METHODS.map((option) => {
          const Icon = ICONS[option];
          const checked = method === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => choose(option)}
              className={cn(
                'flex flex-col items-start gap-2 rounded-xl border p-4 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                checked ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-card hover:bg-muted/60',
              )}
            >
              <Icon aria-hidden="true" className={cn('size-6', checked ? 'text-primary' : 'text-muted-foreground')} />
              <span className="font-semibold text-foreground">{t(`methods.${option}`)}</span>
              <span className="text-sm text-muted-foreground">{t(`methodDescriptions.${option}`)}</span>
            </button>
          );
        })}
      </div>
      <div className="max-w-2xl">
        {method === 'qr' ? (
          <QrClaim signedIn={signedIn} returnPath={returnPath} />
        ) : (
          <InvoiceClaimForm
            key={method}
            mode={method}
            today={today}
            signedIn={signedIn}
            initialBusiness={initialBusiness}
            returnPath={returnPath}
            captcha={captcha}
          />
        )}
      </div>
    </div>
  );
}
