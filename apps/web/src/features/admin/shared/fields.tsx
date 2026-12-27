'use client';

import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@pravah/ui-web/components/form';
import { Input, type InputProps } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { SimpleSelect, type SelectOption } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { useLocale } from 'next-intl';
import { useId, type ReactNode } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { useAdminFormErrors } from './form-errors';

/**
 * Labelled fields over ui-web's `Form*` primitives for the admin forms: label, hint, aria wiring
 * and the translated message, without repeating the markup in every form.
 */
interface FieldBaseProps<TValues extends FieldValues> {
  readonly control: Control<TValues>;
  readonly name: FieldPath<TValues>;
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly className?: string;
}

export function TextField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  emptyAsNull = false,
  ...inputProps
}: FieldBaseProps<TValues> &
  Omit<InputProps, 'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur'> & {
    /** Store an empty field as `null` (optional values such as a phone number). */
    readonly emptyAsNull?: boolean;
  }) {
  const t = useAdminFormErrors();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              {...inputProps}
              name={field.name}
              ref={field.ref}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={(event) => {
                const value = event.target.value;
                field.onChange(emptyAsNull && value.trim() === '' ? null : value);
              }}
              onBlur={field.onBlur}
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

export function TextareaField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  rows = 3,
  maxLength,
  placeholder,
  emptyAsNull = false,
}: FieldBaseProps<TValues> & {
  readonly rows?: number;
  readonly maxLength?: number;
  readonly placeholder?: string;
  readonly emptyAsNull?: boolean;
}) {
  const t = useAdminFormErrors();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Textarea
              name={field.name}
              ref={field.ref}
              rows={rows}
              maxLength={maxLength}
              showCount={maxLength !== undefined}
              placeholder={placeholder}
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={(event) => {
                const value = event.target.value;
                field.onChange(emptyAsNull && value.trim() === '' ? null : value);
              }}
              onBlur={field.onBlur}
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

export function NumberField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  min,
  max,
  unit,
  disabled,
}: FieldBaseProps<TValues> & {
  readonly min?: number;
  readonly max?: number;
  readonly unit?: string;
  readonly disabled?: boolean;
}) {
  const t = useAdminFormErrors();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <NumberInput
              name={field.name}
              ref={field.ref}
              value={typeof field.value === 'number' ? field.value : null}
              onValueChange={field.onChange}
              onBlur={field.onBlur}
              min={min}
              max={max}
              precision={0}
              unit={unit}
              disabled={disabled}
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

/** A money amount in minor units (`"12345"` = ₹123.45); an emptied field reports `""`. */
export function MoneyField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
}: FieldBaseProps<TValues>) {
  const t = useAdminFormErrors();
  const locale = useLocale();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <MoneyInput
              name={field.name}
              ref={field.ref}
              locale={locale}
              value={typeof field.value === 'string' && field.value !== '' ? field.value : null}
              onValueChange={(minor) => field.onChange(minor ?? '')}
              onBlur={field.onBlur}
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

export function SwitchField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
}: FieldBaseProps<TValues>) {
  const t = useAdminFormErrors();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <Switch
            ref={field.ref}
            name={field.name}
            label={label}
            description={description}
            checked={field.value === true}
            onCheckedChange={field.onChange}
            onBlur={field.onBlur}
          />
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

export function SelectField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  options,
  placeholder,
  nullValue,
}: FieldBaseProps<TValues> & {
  readonly options: readonly SelectOption[];
  readonly placeholder?: string;
  /** The option value that stands for `null` in the form (Radix Select needs a string). */
  readonly nullValue?: string;
}) {
  const t = useAdminFormErrors();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <SimpleSelect
              options={options}
              placeholder={placeholder}
              value={
                field.value === null && nullValue !== undefined
                  ? nullValue
                  : typeof field.value === 'string'
                    ? field.value
                    : ''
              }
              onValueChange={(value) =>
                field.onChange(nullValue !== undefined && value === nullValue ? null : value)
              }
            />
          </FormControl>
          {description ? <FormDescription>{description}</FormDescription> : null}
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}

export interface Choice {
  readonly value: string;
  readonly title: string;
  readonly description?: string;
  readonly icon?: ReactNode;
}

/** A required choice between a few outcomes, as radio cards (decision forms). */
export function ChoiceField<TValues extends FieldValues>({
  control,
  name,
  label,
  className,
  choices,
}: Omit<FieldBaseProps<TValues>, 'description'> & { readonly choices: readonly Choice[] }) {
  const t = useAdminFormErrors();
  const labelId = useId();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem className={className}>
          <span id={labelId} className="text-sm leading-none font-medium text-foreground">
            {label}
          </span>
          <RadioGroup
            ref={field.ref}
            name={field.name}
            aria-labelledby={labelId}
            aria-invalid={fieldState.invalid}
            value={typeof field.value === 'string' ? field.value : ''}
            onValueChange={field.onChange}
            className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]"
          >
            {choices.map((choice) => (
              <RadioCard
                key={choice.value}
                value={choice.value}
                title={choice.title}
                description={choice.description}
                icon={choice.icon}
              />
            ))}
          </RadioGroup>
          <FormMessage t={t} />
        </FormItem>
      )}
    />
  );
}
