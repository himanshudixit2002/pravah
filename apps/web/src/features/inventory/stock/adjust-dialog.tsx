'use client';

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
  useWatch,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useRef } from 'react';
import { z } from 'zod';
import { applyActionError } from '@/lib/actions/apply-action-error';
import { RootError } from '@/features/catalog/shared/root-error';
import { adjustStockAction } from '../server/actions';
import type { Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';

const QUANTITY = /^\d+(?:\.\d{1,3})?$/;

export const AdjustFormSchema = z
  .object({
    locationId: z.string().min(1, 'FIELD_REQUIRED'),
    mode: z.enum(['add', 'remove', 'count']),
    quantity: z.string().trim().regex(QUANTITY, 'INVENTORY_INVALID_QUANTITY'),
    kind: z.enum(['adjustment', 'damage']),
    reason: z.string().trim().min(1, 'INVENTORY_REASON_REQUIRED').max(500),
  })
  .refine((values) => values.mode === 'count' || Number(values.quantity) > 0, {
    path: ['quantity'],
    message: 'INVENTORY_INVALID_QUANTITY',
  });

export type AdjustFormValues = z.input<typeof AdjustFormSchema>;

/** The adjustment line for the form: a signed change, or the counted quantity of a stock take. */
export function adjustLine(values: AdjustFormValues, variantId: string) {
  const quantity = values.quantity.trim();
  if (values.mode === 'count') return { variantId, kind: values.kind, counted: quantity };
  return { variantId, kind: values.kind, delta: values.mode === 'remove' ? `-${quantity}` : quantity };
}

export interface AdjustTarget {
  readonly variantId: string;
  readonly name: string;
  readonly unit: string;
  readonly locationId: string | null;
}

export interface AdjustDialogProps {
  readonly orgSlug: string;
  readonly locations: readonly Location[];
  readonly target: AdjustTarget | null;
  readonly onClose: () => void;
}

/** Adds, removes or counts stock of one item at one location; a reason is always recorded. */
export function AdjustDialog({ orgSlug, locations, target, onClose }: AdjustDialogProps) {
  const t = useTranslations('dashboard.inventory.adjust');
  const errors = useInventoryErrors();
  const idempotencyKey = useRef<string | null>(null);
  const form = useZodForm({
    schema: AdjustFormSchema,
    values: {
      locationId: target?.locationId ?? locations[0]?.id ?? '',
      mode: 'add',
      quantity: '',
      kind: 'adjustment',
      reason: '',
    },
  });
  const mode = useWatch({ control: form.control, name: 'mode' });

  const close = () => {
    idempotencyKey.current = null;
    form.reset();
    onClose();
  };

  const submit = async (values: AdjustFormValues) => {
    if (!target) return;
    idempotencyKey.current ??= crypto.randomUUID();
    const result = await adjustStockAction({
      orgSlug,
      locationId: values.locationId,
      reason: values.reason.trim(),
      idempotencyKey: idempotencyKey.current,
      lines: [adjustLine(values, target.variantId)],
    });
    if (!result.ok) {
      applyActionError(form.setError, { ...result.error, message: errors.message(result.error) }, {
        fields: ['locationId', 'quantity', 'reason'],
        mapPath: (path) => (path.startsWith('lines.') ? 'quantity' : path),
      });
      return;
    }
    toast.success(t('done', { name: target.name }));
    close();
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t('title', { name: target?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <Form form={form} onSubmit={submit} className="gap-4">
          <FormField
            control={form.control}
            name="locationId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('location')}</FormLabel>
                <FormControl>
                  <SimpleSelect
                    value={field.value}
                    onValueChange={field.onChange}
                    options={locations.map((location) => ({ value: location.id, label: location.name }))}
                  />
                </FormControl>
                <FormMessage t={errors.text} />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name="mode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('mode')}</FormLabel>
                <FormControl>
                  <RadioGroup value={field.value} onValueChange={field.onChange} className="grid gap-2 sm:grid-cols-3">
                    <RadioCard value="add" title={t('modes.add')} />
                    <RadioCard value="remove" title={t('modes.remove')} />
                    <RadioCard value="count" title={t('modes.count')} />
                  </RadioGroup>
                </FormControl>
              </FormItem>
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="quantity"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{mode === 'count' ? t('counted') : t('quantity')}</FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="decimal" autoComplete="off" suffix={target?.unit} />
                  </FormControl>
                  <FormMessage t={errors.text} />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="kind"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('kind')}</FormLabel>
                  <FormControl>
                    <SimpleSelect
                      value={field.value}
                      onValueChange={field.onChange}
                      options={[
                        { value: 'adjustment', label: t('kinds.adjustment') },
                        { value: 'damage', label: t('kinds.damage') },
                      ]}
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          </div>
          <FormField
            control={form.control}
            name="reason"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('reason')}</FormLabel>
                <FormControl>
                  <Textarea {...field} rows={2} maxLength={500} placeholder={t('reasonPlaceholder')} />
                </FormControl>
                <FormDescription>{t('reasonHint')}</FormDescription>
                <FormMessage t={errors.text} />
              </FormItem>
            )}
          />
          <RootError errorText={errors.text} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close}>
              {t('cancel')}
            </Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {t('save')}
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
