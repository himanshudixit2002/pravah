'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { PINCODE_PATTERN, type AddressDto } from '@pravah/customers';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { toast } from '@pravah/ui-web/components/toaster';
import { MapPin, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { formFieldGuard, inputFieldPath } from '@/features/sales/common/action-paths';
import { KEYED_ISSUES, useFormErrorTranslator } from '@/features/sales/common/form-errors';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import { addAddressAction } from '../../server/actions';

const NO_STATE = 'none';

const AddressFormSchema = z.object({
  label: z.string().trim().max(40),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200),
  city: z.string().trim().min(1).max(100),
  stateCode: z.string(),
  pincode: z
    .string()
    .trim()
    .refine((value) => value === '' || PINCODE_PATTERN.test(value), 'PINCODE_INVALID'),
  isDefault: z.boolean(),
});
type AddressFormValues = z.input<typeof AddressFormSchema>;

const isFormField = formFieldGuard<Path<AddressFormValues>>([
  'label',
  'line1',
  'line2',
  'city',
  'stateCode',
  'pincode',
  'isDefault',
]);

export interface StateOption {
  readonly value: string;
  readonly label: string;
}

function formatAddress(address: AddressDto): string[] {
  const cityLine = [address.city, address.stateCode, address.pincode].filter(Boolean).join(', ');
  return [address.line1, address.line2, cityLine].filter((line): line is string => Boolean(line));
}

/** The customer's postal addresses (one default) with an "add address" dialog. */
export function AddressesCard({
  orgSlug,
  customerId,
  addresses,
  states,
  canManage,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly addresses: readonly AddressDto[];
  readonly states: readonly StateOption[];
  readonly canManage: boolean;
}) {
  const t = useTranslations('dashboard.customers.addresses');
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>{t('title')}</CardTitle>
        {canManage ? (
          <Button size="sm" variant="outline" leadingIcon={<Plus />} onClick={() => setOpen(true)}>
            {t('add')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {addresses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="grid gap-3">
            {addresses.map((address) => (
              <li key={address.id} className="flex gap-3 rounded-lg border border-border p-3 text-sm">
                <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {address.label ?? t('unlabelled')}
                    {address.isDefault ? (
                      <Badge variant="secondary" size="sm">
                        {t('default')}
                      </Badge>
                    ) : null}
                  </p>
                  {formatAddress(address).map((line) => (
                    <p key={line} className="text-muted-foreground">
                      {line}
                    </p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {canManage ? (
        <AddAddressDialog
          orgSlug={orgSlug}
          customerId={customerId}
          states={states}
          open={open}
          onOpenChange={setOpen}
          makeDefault={addresses.length === 0}
        />
      ) : null}
    </Card>
  );
}

function AddAddressDialog({
  orgSlug,
  customerId,
  states,
  open,
  onOpenChange,
  makeDefault,
}: {
  readonly orgSlug: string;
  readonly customerId: string;
  readonly states: readonly StateOption[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly makeDefault: boolean;
}) {
  const t = useTranslations('dashboard.customers.addresses');
  const tError = useFormErrorTranslator();
  const messageFor = useActionErrorMessage();
  const form = useForm<AddressFormValues>({
    resolver: zodResolver(AddressFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues: {
      label: '',
      line1: '',
      line2: '',
      city: '',
      stateCode: NO_STATE,
      pincode: '',
      isDefault: makeDefault,
    },
  });

  const submit = async (values: AddressFormValues) => {
    const blank = (value: string) => (value.trim() === '' ? null : value.trim());
    const result = await addAddressAction({
      orgSlug,
      input: {
        customerId,
        label: blank(values.label),
        line1: values.line1.trim(),
        line2: blank(values.line2),
        city: values.city.trim(),
        stateCode: values.stateCode === NO_STATE ? null : values.stateCode,
        pincode: blank(values.pincode),
        country: 'IN',
        isDefault: values.isDefault,
      },
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        { ...result.error, message: messageFor(result.error) },
        { fields: isFormField, mapPath: inputFieldPath },
      );
      return;
    }
    toast.success(t('added'));
    form.reset();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t('dialogTitle')}</DialogTitle>
          <DialogDescription>{t('dialogDescription')}</DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit} className="gap-4">
          <FormField
            control={form.control}
            name="label"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('label')}</FormLabel>
                <FormControl>
                  <Input {...field} placeholder={t('labelPlaceholder')} maxLength={40} />
                </FormControl>
                <FormMessage t={tError} />
              </FormItem>
            )}
          />
          {(['line1', 'line2'] as const).map((name) => (
            <FormField
              key={name}
              control={form.control}
              name={name}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t(name)}</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={200} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          ))}
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="city"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('city')}</FormLabel>
                  <FormControl>
                    <Input {...field} maxLength={100} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="stateCode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('state')}</FormLabel>
                  <FormControl>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[{ value: NO_STATE, label: t('noState') }, ...states]}
                    />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="pincode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('pincode')}</FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="numeric" maxLength={6} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="isDefault"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border border-border p-3">
                <FormLabel>{t('makeDefault')}</FormLabel>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormRootMessage />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {t('save')}
            </Button>
          </div>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
