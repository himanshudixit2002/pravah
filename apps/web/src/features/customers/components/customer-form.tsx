'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type CreateCustomerOutput, type CustomerDto } from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import { Checkbox } from '@pravah/ui-web/components/checkbox';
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
import { Switch } from '@pravah/ui-web/components/switch';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useForm, type Path } from 'react-hook-form';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { formFieldGuard, inputFieldPath } from '@/features/sales/common/action-paths';
import { KEYED_ISSUES, useFormErrorTranslator } from '@/features/sales/common/form-errors';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import {
  CUSTOMER_FORM_FIELDS,
  CustomerFormSchema,
  customerFormFromDto,
  emptyCustomerForm,
  toCreateCustomerInput,
  toUpdateCustomerInput,
  type CustomerFormOutput,
  type CustomerFormValues,
} from '../model/customer-form';
import { createCustomerAction, updateCustomerAction } from '../server/actions';

const isFormField = formFieldGuard<Path<CustomerFormValues>>([...CUSTOMER_FORM_FIELDS], ['tags']);

export type CustomerFormMode =
  | { readonly kind: 'create'; readonly source?: 'manual' | 'pos'; readonly initialName?: string }
  | { readonly kind: 'edit'; readonly customer: CustomerDto };

export interface CustomerFormProps {
  readonly orgSlug: string;
  readonly mode: CustomerFormMode;
  /** Called with the saved customer (for create: whether it was new or an existing match). */
  readonly onSaved: (customer: CustomerDto, created: boolean) => void;
  readonly onCancel?: (() => void) | undefined;
  /** Hides notes and birthday (the POS quick-create needs only a name and a phone). */
  readonly compact?: boolean | undefined;
}

/**
 * Create or edit a customer: contacts, GSTIN (B2B), birthday, tags, consent and, when creating,
 * a first note. The module normalises phone and email and refuses duplicates
 * (`CUSTOMER_DUPLICATE`); in POS mode the existing customer comes back instead.
 */
export function CustomerForm({ orgSlug, mode, onSaved, onCancel, compact = false }: CustomerFormProps) {
  const t = useTranslations('dashboard.customers.form');
  const tError = useFormErrorTranslator();
  const messageFor = useActionErrorMessage();
  const form = useForm<CustomerFormValues, unknown, CustomerFormOutput>({
    resolver: zodResolver(CustomerFormSchema, KEYED_ISSUES),
    mode: 'onTouched',
    defaultValues:
      mode.kind === 'edit'
        ? customerFormFromDto(mode.customer)
        : emptyCustomerForm(mode.initialName ?? ''),
  });

  const submit = async (values: CustomerFormOutput) => {
    if (mode.kind === 'edit') {
      const result = await updateCustomerAction({
        orgSlug,
        input: toUpdateCustomerInput(mode.customer, values),
      });
      if (!result.ok) {
        applyActionError(
          form.setError,
          { ...result.error, message: messageFor(result.error) },
          { fields: isFormField, mapPath: inputFieldPath },
        );
        return;
      }
      toast.success(t('updated', { name: result.data.displayName }));
      onSaved(result.data, false);
      return;
    }
    const result = await createCustomerAction({
      orgSlug,
      input: toCreateCustomerInput(values, mode.source ?? 'manual'),
    });
    if (!result.ok) {
      applyActionError(
        form.setError,
        { ...result.error, message: messageFor(result.error) },
        { fields: isFormField, mapPath: inputFieldPath },
      );
      return;
    }
    const { customer, created }: CreateCustomerOutput = result.data;
    toast.success(created ? t('created', { name: customer.displayName }) : t('matched', { name: customer.displayName }));
    onSaved(customer, created);
  };

  const pending = form.formState.isSubmitting;

  return (
    <Form form={form} onSubmit={submit} className="gap-4">
      <FormField
        control={form.control}
        name="displayName"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{t('displayName')}</FormLabel>
            <FormControl>
              <Input {...field} autoComplete="off" maxLength={120} placeholder={t('displayNamePlaceholder')} />
            </FormControl>
            <FormMessage t={tError} />
          </FormItem>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('phone')}</FormLabel>
              <FormControl>
                <Input {...field} type="tel" inputMode="tel" autoComplete="off" placeholder="+91 98765 43210" />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('email')}</FormLabel>
              <FormControl>
                <Input {...field} type="email" autoComplete="off" />
              </FormControl>
              <FormMessage t={tError} />
            </FormItem>
          )}
        />
      </div>
      {compact ? null : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="gstin"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('gstin')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      autoComplete="off"
                      maxLength={15}
                      className="font-mono uppercase"
                      placeholder="27ABCDE1234F1Z5"
                    />
                  </FormControl>
                  <FormDescription>{t('gstinHint')}</FormDescription>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="birthday"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('birthday')}</FormLabel>
                  <FormControl>
                    <Input {...field} type="date" />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="isB2b"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border border-border p-3">
                <div className="grid gap-1">
                  <FormLabel>{t('isB2b')}</FormLabel>
                  <FormDescription>{t('isB2bHint')}</FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="tags"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('tags')}</FormLabel>
                <FormControl>
                  <TagInput
                    value={field.value}
                    onChange={field.onChange}
                    max={20}
                    labels={{ placeholder: t('tagsPlaceholder') }}
                  />
                </FormControl>
                <FormMessage t={tError} />
              </FormItem>
            )}
          />
          {mode.kind === 'create' ? (
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('notes')}</FormLabel>
                  <FormControl>
                    <Textarea {...field} rows={3} maxLength={5000} />
                  </FormControl>
                  <FormMessage t={tError} />
                </FormItem>
              )}
            />
          ) : null}
        </>
      )}
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t('consent')}</legend>
        <FormField
          control={form.control}
          name="marketing"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center gap-2">
              <FormControl>
                <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
              </FormControl>
              <FormLabel className="font-normal">{t('consentMarketing')}</FormLabel>
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="whatsapp"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center gap-2">
              <FormControl>
                <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
              </FormControl>
              <FormLabel className="font-normal">{t('consentWhatsapp')}</FormLabel>
            </FormItem>
          )}
        />
      </fieldset>
      <FormRootMessage />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            {t('cancel')}
          </Button>
        ) : null}
        <Button type="submit" loading={pending}>
          {mode.kind === 'edit' ? t('save') : t('create')}
        </Button>
      </div>
    </Form>
  );
}
