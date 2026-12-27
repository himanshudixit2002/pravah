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
import { SimpleSelect, type SelectOption } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import type { ReactNode } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { useFormErrorTranslator } from './form-errors';

/**
 * Labelled form fields over ui-web's `Form*` primitives, so every company-surface form gets the
 * same label, description, aria wiring and translated message without repeating the markup.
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
  ...inputProps
}: FieldBaseProps<TValues> &
  Omit<InputProps, 'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur'>) {
  const t = useFormErrorTranslator();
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
              onChange={(event) => field.onChange(event.target.value)}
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
  rows = 4,
  maxLength,
}: FieldBaseProps<TValues> & { readonly rows?: number; readonly maxLength?: number }) {
  const t = useFormErrorTranslator();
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
              value={typeof field.value === 'string' ? field.value : ''}
              onChange={(event) => field.onChange(event.target.value)}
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

export function SelectField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
  options,
  placeholder,
}: FieldBaseProps<TValues> & {
  readonly options: readonly SelectOption[];
  readonly placeholder?: string;
}) {
  const t = useFormErrorTranslator();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <SimpleSelect
              options={options}
              placeholder={placeholder}
              invalid={fieldState.invalid}
              value={typeof field.value === 'string' ? field.value : ''}
              onValueChange={(value) => field.onChange(value)}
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
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <Switch
            label={label}
            description={description}
            checked={field.value === true}
            onCheckedChange={(checked) => field.onChange(checked)}
            onBlur={field.onBlur}
            name={field.name}
          />
        </FormItem>
      )}
    />
  );
}
