'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { BranchCodeSchema, GstinSchema, type BranchDto, type OpeningHours } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { PhoneInput } from '@pravah/ui-web/components/phone-input';
import type { SelectOption } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { ExternalLink, LocateFixed } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import type { ActionResult } from '@/lib/actions/action-result';
import { applyActionError, stripPrefixes } from '../shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '../shared/form-errors';
import { SelectField, TextField } from '../shared/form-fields';
import { hoursIssues, toHoursInput, type HoursInput } from './hours';
import { OpeningHoursEditor } from './opening-hours-editor';

const optional = (schema: z.ZodType, message: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === '' || schema.safeParse(value).success, { message });

const BranchFormSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .refine((value) => BranchCodeSchema.safeParse(value).success, { message: 'BRANCH_CODE_INVALID' }),
    line1: z.string().trim().max(200),
    line2: z.string().trim().max(200),
    city: z.string().trim().max(100),
    stateCode: z.string(),
    postalCode: z.string().trim().max(20),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
    phone: z.string().nullable(),
    email: optional(z.email(), 'EMAIL_INVALID'),
    gstin: optional(GstinSchema, 'GSTIN_INVALID'),
    openingHours: z.custom<OpeningHours>(),
  })
  .superRefine((value, ctx) => {
    if ((value.latitude === null) !== (value.longitude === null)) {
      ctx.addIssue({ code: 'custom', path: ['longitude'], message: 'COORDINATES_PAIR' });
    }
    if (hoursIssues(value.openingHours).length > 0) {
      ctx.addIssue({ code: 'custom', path: ['openingHours'], message: 'HOURS_INVALID' });
    }
  });
export type BranchFormValues = z.infer<typeof BranchFormSchema>;

/** What the create and update use cases receive (the parent adds the id and version). */
export interface BranchPayload {
  readonly name: string;
  readonly code: string;
  readonly address: {
    readonly line1: string | null;
    readonly line2: string | null;
    readonly city: string | null;
    readonly state: string | null;
    readonly stateCode: string | null;
    readonly postalCode: string | null;
    readonly country: string;
  };
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly openingHours: HoursInput;
}

const orNull = (value: string) => (value === '' ? null : value);

function toPayload(values: BranchFormValues, stateNames: Readonly<Record<string, string>>): BranchPayload {
  return {
    name: values.name,
    code: values.code,
    address: {
      line1: orNull(values.line1),
      line2: orNull(values.line2),
      city: orNull(values.city),
      state: values.stateCode ? (stateNames[values.stateCode] ?? null) : null,
      stateCode: orNull(values.stateCode),
      postalCode: orNull(values.postalCode),
      country: 'IN',
    },
    latitude: values.latitude,
    longitude: values.longitude,
    phone: values.phone,
    email: orNull(values.email),
    gstin: orNull(values.gstin),
    openingHours: toHoursInput(values.openingHours),
  };
}

export function branchFormValues(branch: BranchDto | null): BranchFormValues {
  return {
    name: branch?.name ?? '',
    code: branch?.code ?? '',
    line1: branch?.address.line1 ?? '',
    line2: branch?.address.line2 ?? '',
    city: branch?.address.city ?? '',
    stateCode: branch?.address.stateCode ?? '',
    postalCode: branch?.address.postalCode ?? '',
    latitude: branch?.latitude ?? null,
    longitude: branch?.longitude ?? null,
    phone: branch?.phone ?? null,
    email: branch?.email ?? '',
    gstin: branch?.gstin ?? '',
    openingHours: branch?.openingHours ?? { weekly: {}, holidays: [] },
  };
}

export interface BranchFormProps {
  readonly branch: BranchDto | null;
  readonly stateOptions: readonly SelectOption[];
  /** GST state code → canonical state name stored on the address. */
  readonly stateNames: Readonly<Record<string, string>>;
  readonly timeZone: string;
  readonly onSave: (payload: BranchPayload) => Promise<ActionResult<BranchDto>>;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}

/** Create or edit a branch: address with a map pin, contact, GSTIN and opening hours. */
export function BranchForm({
  branch,
  stateOptions,
  stateNames,
  timeZone,
  onSave,
  onDone,
  onCancel,
}: BranchFormProps) {
  const t = useTranslations('dashboard.company.branches.form');
  const tActions = useTranslations('common.actions');
  const te = useFormErrorTranslator();
  const form = useForm({
    resolver: zodResolver(BranchFormSchema, KEYED_ERRORS),
    defaultValues: branchFormValues(branch),
    mode: 'onTouched',
  });
  const [latitude, longitude] = useWatch({ control: form.control, name: ['latitude', 'longitude'] });

  const locate = () =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        form.setValue('latitude', Number(coords.latitude.toFixed(6)), { shouldDirty: true });
        form.setValue('longitude', Number(coords.longitude.toFixed(6)), { shouldDirty: true });
      },
      () => toast.error(t('locateFailed')),
      { enableHighAccuracy: true, timeout: 10_000 },
    );

  const submit = async (values: BranchFormValues) => {
    const result = await onSave(toPayload(values, stateNames));
    if (result.ok) {
      toast.success(branch ? t('updated', { name: result.data.name }) : t('created', { name: result.data.name }));
      onDone();
      return;
    }
    applyActionError(form.setError, result.error, {
      mapPath: (path) => {
        const field = stripPrefixes('input.address.', 'input.', 'address.')(path);
        return field === 'location' ? 'longitude' : field;
      },
    });
  };

  return (
    <Form form={form} onSubmit={submit}>
      <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
        <TextField<BranchFormValues> control={form.control} name="name" label={t('name')} maxLength={120} />
        <TextField<BranchFormValues>
          control={form.control}
          name="code"
          label={t('code')}
          description={branch ? t('codeFixed') : t('codeHint')}
          readOnly={branch !== null}
          maxLength={20}
          className="uppercase"
        />
      </div>
      <fieldset className="grid gap-4">
        <legend className="mb-1 text-sm font-semibold">{t('address')}</legend>
        <TextField<BranchFormValues> control={form.control} name="line1" label={t('line1')} />
        <TextField<BranchFormValues> control={form.control} name="line2" label={t('line2')} />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField<BranchFormValues> control={form.control} name="city" label={t('city')} />
          <SelectField<BranchFormValues>
            control={form.control}
            name="stateCode"
            label={t('state')}
            placeholder={t('statePlaceholder')}
            options={stateOptions}
          />
          <TextField<BranchFormValues>
            control={form.control}
            name="postalCode"
            label={t('postalCode')}
            inputMode="numeric"
            maxLength={10}
          />
        </div>
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="mb-1 text-sm font-semibold">{t('pin')}</legend>
        <p className="text-sm text-muted-foreground">{t('pinHint')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(['latitude', 'longitude'] as const).map((key) => (
            <FormField
              key={key}
              control={form.control}
              name={key}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t(key)}</FormLabel>
                  <FormControl>
                    <NumberInput
                      value={field.value}
                      onValueChange={(next) => field.onChange(next)}
                      onBlur={field.onBlur}
                      precision={6}
                      min={key === 'latitude' ? -90 : -180}
                      max={key === 'latitude' ? 90 : 180}
                    />
                  </FormControl>
                  <FormMessage t={te} />
                </FormItem>
              )}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" leadingIcon={<LocateFixed />} onClick={locate}>
            {t('useLocation')}
          </Button>
          {latitude !== null && longitude !== null ? (
            <Button asChild variant="ghost" size="sm" leadingIcon={<ExternalLink />}>
              <a
                href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t('openMap')}
              </a>
            </Button>
          ) : null}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('phone')}</FormLabel>
              <FormControl>
                <PhoneInput
                  value={field.value}
                  onValueChange={(e164) => field.onChange(e164)}
                  defaultCountry="IN"
                  countryLabel={t('countryCode')}
                />
              </FormControl>
              <FormMessage t={te} />
            </FormItem>
          )}
        />
        <TextField<BranchFormValues> control={form.control} name="email" label={t('email')} type="email" />
      </div>
      <TextField<BranchFormValues>
        control={form.control}
        name="gstin"
        label={t('gstin')}
        description={t('gstinHint')}
        maxLength={15}
        className="uppercase"
      />
      <FormField
        control={form.control}
        name="openingHours"
        render={({ field }) => (
          <FormItem>
            <p className="text-sm font-semibold">{t('hours')}</p>
            <OpeningHoursEditor value={field.value} onChange={(next) => field.onChange(next)} timeZone={timeZone} />
            <FormMessage t={te} />
          </FormItem>
        )}
      />
      <FormRootMessage />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {tActions('cancel')}
        </Button>
        <Button type="submit" loading={form.formState.isSubmitting}>
          {branch ? tActions('save') : t('create')}
        </Button>
      </div>
    </Form>
  );
}
