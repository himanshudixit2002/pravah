'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AddFixedAssetInputSchema, IsoDateSchema } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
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
import { Label } from '@pravah/ui-web/components/label';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { CalendarClock, PackageX, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useForm, useWatch, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { addFixedAsset, disposeFixedAsset, runDepreciation } from '../server/actions/planning';
import { financeFieldPath, formFieldGuard } from '../shared/action-errors';
import { isIsoDate } from '../shared/dates';
import { compareMinor, isPositiveMinor } from '../shared/money';
import { financePaths } from '../shared/paths';
import { useActionRunner } from '../shared/use-action';
import { KEYED_ISSUES, useFinanceErrorTranslator } from '../shared/use-form-errors';

const NOT_PAID = '__none__';

const AssetFormSchema = z
  .object({
    name: AddFixedAssetInputSchema.shape.name,
    cost: z.string().nullable(),
    salvage: z.string().nullable(),
    purchaseDate: IsoDateSchema,
    method: z.enum(['slm', 'wdv']),
    lifeYears: z.number().int().min(1).max(60),
    /** WDV rate in percent with two decimals, as typed. */
    ratePercent: z.number().min(0).max(100).nullable(),
    paidFrom: z.string(),
  })
  .superRefine((values, ctx) => {
    if (!isPositiveMinor(values.cost)) {
      ctx.addIssue({ code: 'custom', path: ['cost'], message: 'AMOUNT_POSITIVE' });
    } else if (values.salvage !== null && compareMinor(values.salvage, values.cost ?? '0') >= 0) {
      ctx.addIssue({ code: 'custom', path: ['salvage'], message: 'SALVAGE_TOO_HIGH' });
    }
    if (values.method === 'wdv' && (values.ratePercent === null || values.ratePercent <= 0)) {
      ctx.addIssue({ code: 'custom', path: ['ratePercent'], message: 'RATE_REQUIRED' });
    }
  });
type AssetFormValues = z.input<typeof AssetFormSchema>;

const isFormField = formFieldGuard<Path<AssetFormValues>>([
  'name',
  'cost',
  'salvage',
  'purchaseDate',
  'method',
  'lifeYears',
  'ratePercent',
  'paidFrom',
]);

/** Percent with up to two decimals to whole basis points (12.5% → 1250), without floats drifting. */
export function percentToBasisPoints(percent: number): string {
  return Math.round(percent * 100).toString();
}

/** Registers a fixed asset; when paid from a bank account the purchase posts at once. */
export function AddFixedAssetDialog({
  orgSlug,
  bankAccounts,
  currency,
  today,
}: {
  readonly orgSlug: string;
  readonly bankAccounts: readonly { readonly id: string; readonly name: string }[];
  readonly currency: string;
  readonly today: string;
}) {
  const t = useTranslations('dashboard.accounting.assets.form');
  const tError = useFinanceErrorTranslator();
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const form = useForm<AssetFormValues>({
    resolver: zodResolver(AssetFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      cost: null,
      salvage: null,
      purchaseDate: today,
      method: 'slm',
      lifeYears: 5,
      ratePercent: null,
      paidFrom: NOT_PAID,
    },
  });
  const method = useWatch({ control: form.control, name: 'method' });

  const submit = async (values: AssetFormValues) => {
    const result = await addFixedAsset({
      orgSlug,
      input: {
        name: values.name.trim(),
        cost: { amount: values.cost ?? '0', currency },
        ...(isPositiveMinor(values.salvage)
          ? { salvage: { amount: values.salvage ?? '0', currency } }
          : {}),
        purchaseDate: values.purchaseDate,
        method: values.method,
        lifeYears: values.lifeYears,
        rateBasisPoints:
          values.method === 'wdv' && values.ratePercent !== null
            ? percentToBasisPoints(values.ratePercent)
            : null,
        paidFromBankAccountId: values.paidFrom === NOT_PAID ? null : values.paidFrom,
      },
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        result.error,
        {
          fields: isFormField,
          mapPath: (path) => {
            const field = financeFieldPath(path);
            if (field === 'rateBasisPoints') return 'ratePercent';
            if (field === 'paidFromBankAccountId') return 'paidFrom';
            return field;
          },
        },
      );
      return;
    }
    toast.success(t('created', { name: result.data.name }));
    form.reset();
    setOpen(false);
    router.push(financePaths(orgSlug).accounting.asset(result.data.id));
  };

  return (
    <>
      <Button leadingIcon={<Plus />} onClick={() => setOpen(true)}>
        {t('open')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <Form form={form} onSubmit={submit} className="gap-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('name')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={t('namePlaceholder')} maxLength={120} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              {(['cost', 'salvage'] as const).map((name) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t(name)}</FormLabel>
                      <FormControl>
                        <MoneyInput
                          value={field.value ?? null}
                          onValueChange={field.onChange}
                          onBlur={field.onBlur}
                          currency={currency}
                          locale={locale}
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
              ))}
              <FormField
                control={form.control}
                name="purchaseDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('purchaseDate')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="method"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('method')}</FormLabel>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      aria-label={t('method')}
                      options={[
                        { value: 'slm', label: t('slm') },
                        { value: 'wdv', label: t('wdv') },
                      ]}
                    />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="lifeYears"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('lifeYears')}</FormLabel>
                    <FormControl>
                      <NumberInput
                        value={field.value}
                        onValueChange={(value) => field.onChange(value ?? 1)}
                        min={1}
                        max={60}
                        precision={0}
                        unit={t('years')}
                      />
                    </FormControl>
                    <FormMessage t={tError} />
                  </FormItem>
                )}
              />
              {method === 'wdv' ? (
                <FormField
                  control={form.control}
                  name="ratePercent"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('rate')}</FormLabel>
                      <FormControl>
                        <NumberInput
                          value={field.value ?? null}
                          onValueChange={field.onChange}
                          min={0}
                          max={100}
                          precision={2}
                          unit="%"
                        />
                      </FormControl>
                      <FormMessage t={tError} />
                    </FormItem>
                  )}
                />
              ) : null}
            </div>
            <FormField
              control={form.control}
              name="paidFrom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('paidFrom')}</FormLabel>
                  <SimpleSelect
                    value={field.value}
                    onValueChange={field.onChange}
                    aria-label={t('paidFrom')}
                    options={[
                      { value: NOT_PAID, label: t('alreadyBooked') },
                      ...bankAccounts.map((bank) => ({ value: bank.id, label: bank.name })),
                    ]}
                  />
                  <FormDescription>{t('paidFromHint')}</FormDescription>
                </FormItem>
              )}
            />
            <FormRootMessage />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                {t('create')}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Posts every month of depreciation due up to a date; months already posted are skipped. */
export function RunDepreciationButton({
  orgSlug,
  today,
  assetId,
}: {
  readonly orgSlug: string;
  readonly today: string;
  readonly assetId?: string;
}) {
  const t = useTranslations('dashboard.accounting.assets.run');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [asOf, setAsOf] = useState(today);
  const { pending, run } = useActionRunner();
  return (
    <>
      <Button variant="outline" leadingIcon={<CalendarClock />} onClick={() => setOpen(true)}>
        {t('open')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-asof`}>{t('asOf')}</Label>
            <Input
              id={`${id}-asof`}
              type="date"
              value={asOf}
              max={today}
              onChange={(event) => setAsOf(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              loading={pending}
              disabled={!isIsoDate(asOf)}
              onClick={() =>
                run(
                  () =>
                    runDepreciation({
                      orgSlug,
                      input: { asOf, ...(assetId ? { assetId } : {}) },
                    }),
                  {
                    onSuccess: (output) => {
                      toast.success(t('done', { count: output.posted.length }));
                      setOpen(false);
                    },
                  },
                )
              }
            >
              {t('submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Sells or scraps an asset: removes cost and depreciation and books the gain or loss. */
export function DisposeAssetDialog({
  orgSlug,
  asset,
  bankAccounts,
  currency,
  today,
}: {
  readonly orgSlug: string;
  readonly asset: { readonly id: string; readonly name: string; readonly version: number };
  readonly bankAccounts: readonly { readonly id: string; readonly name: string }[];
  readonly currency: string;
  readonly today: string;
}) {
  const t = useTranslations('dashboard.accounting.assets.dispose');
  const locale = useLocale();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [proceeds, setProceeds] = useState<string | null>(null);
  const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id ?? '');
  const { pending, run } = useActionRunner();
  const sold = isPositiveMinor(proceeds);
  return (
    <>
      <Button variant="outline" leadingIcon={<PackageX />} onClick={() => setOpen(true)}>
        {t('open')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('title', { name: asset.name })}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-date`}>{t('date')}</Label>
              <Input
                id={`${id}-date`}
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-proceeds`}>{t('proceeds')}</Label>
              <MoneyInput
                id={`${id}-proceeds`}
                value={proceeds}
                onValueChange={setProceeds}
                currency={currency}
                locale={locale}
              />
            </div>
          </div>
          {sold ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-bank`}>{t('bankAccount')}</Label>
              <SimpleSelect
                id={`${id}-bank`}
                value={bankAccountId}
                onValueChange={setBankAccountId}
                options={bankAccounts.map((bank) => ({ value: bank.id, label: bank.name }))}
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('writeOffHint')}</p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={pending}
              disabled={!isIsoDate(date) || (sold && bankAccountId === '')}
              onClick={() =>
                run(
                  () =>
                    disposeFixedAsset({
                      orgSlug,
                      input: {
                        assetId: asset.id,
                        expectedVersion: asset.version,
                        disposedAt: date,
                        proceeds: sold ? { amount: proceeds ?? '0', currency } : null,
                        proceedsBankAccountId: sold ? bankAccountId : null,
                      },
                    }),
                  { success: t('done'), onSuccess: () => setOpen(false) },
                )
              }
            >
              {t('submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
