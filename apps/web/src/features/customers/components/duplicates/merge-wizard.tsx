'use client';

import { type CustomerDto } from '@pravah/customers';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { RadioGroup, RadioGroupItem } from '@pravah/ui-web/components/radio-group';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { toast } from '@pravah/ui-web/components/toaster';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { Alert } from '@/features/sales/common/alert';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import { previewMerge, type MergeField } from '../../model/merge-preview';
import { mergeCustomersAction } from '../../server/actions';

export interface MergeWizardProps {
  readonly orgSlug: string;
  readonly customers: readonly CustomerDto[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly timeZone: string;
}

/** The record most likely to keep: linked to an account first, then the most recently updated. */
export function suggestSurvivor(customers: readonly CustomerDto[]): CustomerDto | undefined {
  return [...customers].sort((a, b) => {
    if (a.linked !== b.linked) return a.linked ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  })[0];
}

/**
 * Merge in two steps: choose the record that stays, then review the merged profile (which record
 * each filled-in field comes from, problems that block the merge) and confirm. The module repoints
 * invoices, orders and addresses to the survivor and retires the others.
 */
export function MergeWizard({ orgSlug, customers, open, onOpenChange, timeZone }: MergeWizardProps) {
  const t = useTranslations('dashboard.customers.merge');
  const format = useFormatter();
  const messageFor = useActionErrorMessage();
  const [step, setStep] = useState<'choose' | 'review'>('choose');
  const [survivorId, setSurvivorId] = useState(() => suggestSurvivor(customers)?.id ?? '');
  const [pending, startTransition] = useTransition();

  const survivor = customers.find((customer) => customer.id === survivorId);
  const others = customers.filter((customer) => customer.id !== survivorId);
  const preview = survivor ? previewMerge(survivor, others) : null;
  const nameOf = (id: string) => customers.find((customer) => customer.id === id)?.displayName ?? '';

  const close = (next: boolean) => {
    if (!next) setStep('choose');
    onOpenChange(next);
  };

  const confirm = () => {
    if (!survivor) return;
    startTransition(async () => {
      const result = await mergeCustomersAction({
        orgSlug,
        input: { survivorId: survivor.id, loserIds: others.map((other) => other.id) },
      });
      if (!result.ok) {
        toast.error(messageFor(result.error));
        return;
      }
      toast.success(t('merged', { name: result.data.displayName, count: others.length }));
      close(false);
    });
  };

  const fieldRow = (field: MergeField, label: string, value: string | null) => {
    const source = preview?.sources[field];
    return (
      <TableRow key={field}>
        <TableCell className="text-muted-foreground">{label}</TableCell>
        <TableCell>{value ?? '—'}</TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {source ? t('fromRecord', { name: nameOf(source) }) : null}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{step === 'choose' ? t('chooseTitle') : t('reviewTitle')}</DialogTitle>
          <DialogDescription>
            {step === 'choose' ? t('chooseDescription') : t('reviewDescription')}
          </DialogDescription>
        </DialogHeader>
        {step === 'choose' ? (
          <RadioGroup value={survivorId} onValueChange={setSurvivorId} aria-label={t('chooseTitle')}>
            {customers.map((customer) => (
              <label
                key={customer.id}
                htmlFor={`survivor-${customer.id}`}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-[button[data-state=checked]]:border-primary"
              >
                <RadioGroupItem id={`survivor-${customer.id}`} value={customer.id} className="mt-1" />
                <span className="grid min-w-0 flex-1 gap-0.5 text-sm">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {customer.displayName}
                    {customer.linked ? (
                      <Badge variant="success" size="sm">
                        {t('linked')}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground">
                    {[customer.phone, customer.email].filter(Boolean).join(' · ') || t('noContact')}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t('updated', {
                      date: format.dateTime(new Date(customer.updatedAt), { dateStyle: 'medium', timeZone }),
                    })}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        ) : preview ? (
          <div className="grid gap-4">
            {preview.problems.map((problem) => (
              <Alert key={problem} tone="destructive">
                {t(`problems.${problem}`)}
              </Alert>
            ))}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('field')}</TableHead>
                  <TableHead>{t('result')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('source')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="text-muted-foreground">{t('fields.name')}</TableCell>
                  <TableCell className="font-medium">{preview.displayName}</TableCell>
                  <TableCell />
                </TableRow>
                {fieldRow('phone', t('fields.phone'), preview.phone)}
                {fieldRow('email', t('fields.email'), preview.email)}
                {fieldRow('gstin', t('fields.gstin'), preview.gstin)}
                {fieldRow('birthday', t('fields.birthday'), preview.birthday)}
                <TableRow>
                  <TableCell className="text-muted-foreground">{t('fields.tags')}</TableCell>
                  <TableCell>{preview.tags.length > 0 ? preview.tags.join(', ') : '—'}</TableCell>
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell className="text-muted-foreground">{t('fields.type')}</TableCell>
                  <TableCell>{preview.isB2b ? t('b2b') : t('b2c')}</TableCell>
                  <TableCell />
                </TableRow>
              </TableBody>
            </Table>
            <p className="text-sm text-muted-foreground">{t('consentKept')}</p>
            <p className="text-sm text-muted-foreground">
              {t('retired', { count: others.length, names: others.map((o) => o.displayName).join(', ') })}
            </p>
          </div>
        ) : null}
        <DialogFooter>
          {step === 'choose' ? (
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                {t('cancel')}
              </Button>
              <Button disabled={!survivor} onClick={() => setStep('review')}>
                {t('next')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={pending} onClick={() => setStep('choose')}>
                {t('back')}
              </Button>
              <Button
                variant="destructive"
                loading={pending}
                disabled={!preview || preview.problems.length > 0}
                onClick={confirm}
              >
                {t('confirm', { count: others.length + 1 })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
