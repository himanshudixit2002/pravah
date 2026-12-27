'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { toast } from '@pravah/ui-web/components/toaster';
import { CalendarClock, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { formatDate } from '@/i18n/format';
import { cancelClosure, requestClosure } from '../actions';

export interface AccountClosureCardProps {
  readonly orgSlug: string;
  readonly organizationName: string;
  readonly timeZone: string;
  /** When the pending closure takes effect, or null when none is pending. */
  readonly scheduledFor: string | null;
  readonly graceDays: number;
  /** `organization.close`: owners only by default. */
  readonly canClose: boolean;
}

type Step = 'closed' | 'explain' | 'confirm';

/**
 * Account closure with two deliberate steps: an explanation of what happens, then retyping the
 * business address. A pending closure can be cancelled until it takes effect.
 */
export function AccountClosureCard({
  orgSlug,
  organizationName,
  timeZone,
  scheduledFor,
  graceDays,
  canClose,
}: AccountClosureCardProps) {
  const t = useTranslations('dashboard.company.settings.closure');
  const tActions = useTranslations('common.actions');
  const locale = useLocale();
  const inputId = useId();
  const [step, setStep] = useState<Step>('closed');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const close = () => {
    setStep('closed');
    setTyped('');
    setError(null);
  };

  const confirm = () =>
    startTransition(async () => {
      const result = await requestClosure({ orgSlug, confirmSlug: typed });
      if (result.ok) {
        close();
        toast.success(t('requested'));
      } else {
        setError(result.error.fieldErrors.confirmSlug?.[0] ?? result.error.message);
      }
    });

  const keep = () =>
    startTransition(async () => {
      const result = await cancelClosure({ orgSlug });
      if (result.ok) toast.success(t('cancelled'));
      else toast.error(result.error.message);
    });

  if (scheduledFor) {
    return (
      <Card className="border-warning/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <CalendarClock aria-hidden="true" className="size-5 text-warning" />
            {t('scheduledTitle')}
          </CardTitle>
          <CardDescription>
            {t('scheduledBody', {
              name: organizationName,
              date: formatDate(scheduledFor, { locale, timeZone }),
            })}
          </CardDescription>
        </CardHeader>
        {canClose ? (
          <CardFooter className="justify-end">
            <Button loading={pending} onClick={keep}>
              {t('cancel')}
            </Button>
          </CardFooter>
        ) : null}
      </Card>
    );
  }

  return (
    <Card className="border-destructive/30">
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{t('description', { days: graceDays })}</CardDescription>
      </CardHeader>
      <CardContent>
        {canClose ? null : <p className="text-sm text-muted-foreground">{t('noPermission')}</p>}
      </CardContent>
      <CardFooter className="justify-end">
        <Button variant="destructive" disabled={!canClose} onClick={() => setStep('explain')}>
          {t('start')}
        </Button>
      </CardFooter>

      <Dialog open={step !== 'closed'} onOpenChange={(open) => (open ? null : close())}>
        <DialogContent>
          {step === 'explain' ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <TriangleAlert aria-hidden="true" className="size-5 text-destructive" />
                  {t('stepOneTitle', { name: organizationName })}
                </DialogTitle>
                <DialogDescription>{t('stepOneBody', { days: graceDays })}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={close}>
                  {tActions('cancel')}
                </Button>
                <Button variant="destructive" onClick={() => setStep('confirm')}>
                  {tActions('continue')}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t('stepTwoTitle')}</DialogTitle>
                <DialogDescription>{t('stepTwoBody', { slug: orgSlug })}</DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                <Label htmlFor={inputId}>{t('confirmLabel')}</Label>
                <Input
                  id={inputId}
                  value={typed}
                  autoComplete="off"
                  spellCheck={false}
                  invalid={error !== null}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                  onChange={(event) => {
                    setTyped(event.target.value);
                    setError(null);
                  }}
                />
                {error ? (
                  <p id={`${inputId}-error`} role="alert" className="text-xs text-destructive">
                    {error}
                  </p>
                ) : null}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={close} disabled={pending}>
                  {tActions('cancel')}
                </Button>
                <Button
                  variant="destructive"
                  loading={pending}
                  disabled={typed.trim().toLowerCase() !== orgSlug}
                  onClick={confirm}
                >
                  {t('confirm')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
