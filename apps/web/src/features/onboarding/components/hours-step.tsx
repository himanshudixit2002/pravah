'use client';

import { type OpeningHours } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Form,
  FormField,
  FormRootMessage,
  useFieldArray,
  useFormContext,
  useFormState,
  useZodForm,
} from '@pravah/ui-web/components/form';
import { Switch } from '@pravah/ui-web/components/switch';
import { Copy, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useId } from 'react';
import {
  HOURS_PRESETS,
  MAX_RANGES_PER_DAY,
  WEEKDAYS,
  copyMondayToAll,
  toOpeningHours,
  toWeeklyHours,
  type StoredOpeningHours,
  type WeeklyHours,
  type Weekday,
} from '../lib/opening-hours';
import { HoursStepSchema, type HoursStepOutput, type HoursStepValues } from '../schemas';
import { useOnboardingValidationTranslator } from './onboarding-form-message';
import { StepActions } from './step-actions';
import { useStepSubmit, type StepSave } from './use-step-form';

const FIELDS = WEEKDAYS.map((day) => `weekly.${day}` as const);

/** The form edits plain arrays; the lib's weekly model is read-only. */
function editable(weekly: WeeklyHours): HoursStepValues['weekly'] {
  const day = (key: Weekday) => ({
    open: weekly[key].open,
    ranges: weekly[key].ranges.map((range) => ({ open: range.open, close: range.close })),
  });
  return {
    mon: day('mon'),
    tue: day('tue'),
    wed: day('wed'),
    thu: day('thu'),
    fri: day('fri'),
    sat: day('sat'),
    sun: day('sun'),
  };
}

/** The schema's message for one slot (`TIME_RANGE_INVALID` on its closing time), translated. */
function RangeError({ day, index }: { readonly day: Weekday; readonly index: number }) {
  const translate = useOnboardingValidationTranslator();
  const { errors } = useFormState<HoursStepValues>({ name: `weekly.${day}.ranges.${index}.close` });
  const message = errors.weekly?.[day]?.ranges?.[index]?.close?.message;
  if (!message) return null;
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {translate(message) ?? message}
    </p>
  );
}

function DayRow({ day }: { readonly day: Weekday }) {
  const t = useTranslations('onboarding.hours');
  const switchId = useId();
  const { control, watch } = useFormContext<HoursStepValues>();
  const { fields, append, remove } = useFieldArray({ control, name: `weekly.${day}.ranges` });
  const open = watch(`weekly.${day}.open`);
  return (
    <div className="grid gap-3 border-b border-border py-3 last:border-b-0 @lg:grid-cols-[9rem_1fr]">
      <div className="flex items-center justify-between gap-3 @lg:justify-start">
        <label htmlFor={switchId} className="text-sm font-medium">
          {t(`days.${day}`)}
        </label>
        <FormField
          control={control}
          name={`weekly.${day}.open`}
          render={({ field }) => (
            <Switch
              id={switchId}
              checked={field.value}
              onCheckedChange={field.onChange}
              aria-label={`${t(`days.${day}`)}: ${field.value ? t('open') : t('closed')}`}
            />
          )}
        />
      </div>
      {open ? (
        <div className="grid gap-2">
          {fields.map((range, index) => (
            <div key={range.id} className="grid gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <FormField
                  control={control}
                  name={`weekly.${day}.ranges.${index}.open`}
                  render={({ field }) => (
                    <input
                      type="time"
                      aria-label={`${t(`days.${day}`)} ${t('opens')}`}
                      className="h-10 rounded-md border border-input bg-background px-2 text-sm tabular-nums dark:bg-card"
                      {...field}
                    />
                  )}
                />
                <span aria-hidden="true" className="text-muted-foreground">
                  –
                </span>
                <FormField
                  control={control}
                  name={`weekly.${day}.ranges.${index}.close`}
                  render={({ field }) => (
                    <input
                      type="time"
                      aria-label={`${t(`days.${day}`)} ${t('closes')}`}
                      className="h-10 rounded-md border border-input bg-background px-2 text-sm tabular-nums dark:bg-card"
                      {...field}
                    />
                  )}
                />
                {fields.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => remove(index)}
                    aria-label={t('removeRange')}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              <RangeError day={day} index={index} />
            </div>
          ))}
          {fields.length < MAX_RANGES_PER_DAY ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="justify-self-start px-0"
              onClick={() => append({ open: '16:00', close: '21:00' })}
              leadingIcon={<Plus />}
            >
              {t('addRange')}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="self-center text-sm text-muted-foreground">{t('closed')}</p>
      )}
    </div>
  );
}

export interface HoursStepProps {
  readonly hours: OpeningHours;
  readonly onSave: StepSave<{ readonly openingHours: StoredOpeningHours }>;
  readonly onBack: () => void;
  readonly onSkip: () => void;
}

/** A weekly editor: open or closed per day, up to four time slots, presets and "copy Monday". */
export function HoursStep({ hours, onSave, onBack, onSkip }: HoursStepProps) {
  const t = useTranslations('onboarding.hours');
  const form = useZodForm({
    schema: HoursStepSchema,
    defaultValues: { weekly: editable(toWeeklyHours(hours)) },
  });
  const save = useCallback(
    (values: HoursStepOutput) =>
      onSave({ openingHours: toOpeningHours(values.weekly, hours.holidays) }),
    [hours.holidays, onSave],
  );
  const { pending, onSubmit } = useStepSubmit(form, FIELDS, save);
  const fill = (weekly: WeeklyHours) =>
    form.reset({ weekly: editable(weekly) }, { keepDefaultValues: true });

  return (
    <Form form={form} onSubmit={onSubmit} className="grid-cols-1 gap-5">
      <FormRootMessage />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">{t('presetsLabel')}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => fill(HOURS_PRESETS.daily)}>
          {t('presetDaily')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fill(HOURS_PRESETS.weekdays)}
        >
          {t('presetWeekdays')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leadingIcon={<Copy />}
          onClick={() => fill(copyMondayToAll(form.getValues('weekly')))}
        >
          {t('copyToAll')}
        </Button>
      </div>
      <div className="rounded-lg border border-border px-4">
        {WEEKDAYS.map((day) => (
          <DayRow key={day} day={day} />
        ))}
      </div>
      <StepActions onBack={onBack} onSkip={onSkip} pending={pending} />
    </Form>
  );
}
