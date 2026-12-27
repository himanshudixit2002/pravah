'use client';

import { Button } from '@pravah/ui-web/components/button';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface StepActionsProps {
  /** Goes to the previous step; hidden on the first one. */
  readonly onBack?: (() => void) | undefined;
  /** Optional steps can be skipped without saving. */
  readonly onSkip?: (() => void) | undefined;
  readonly submitLabel?: string | undefined;
  readonly pending?: boolean | undefined;
  /** `submit` for forms; `button` with `onContinue` for steps without a form. */
  readonly onContinue?: (() => void) | undefined;
}

/** Back on the left; skip and the primary action on the right (stacked on phones). */
export function StepActions({
  onBack,
  onSkip,
  submitLabel,
  pending,
  onContinue,
}: StepActionsProps) {
  const t = useTranslations('onboarding.nav');
  return (
    <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack} leadingIcon={<ArrowLeft />}>
            {t('back')}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row">
        {onSkip ? (
          <Button type="button" variant="outline" onClick={onSkip} disabled={pending}>
            {t('skip')}
          </Button>
        ) : null}
        <Button
          type={onContinue ? 'button' : 'submit'}
          onClick={onContinue}
          loading={pending}
          trailingIcon={<ArrowRight />}
        >
          {submitLabel ?? t('continue')}
        </Button>
      </div>
    </div>
  );
}
