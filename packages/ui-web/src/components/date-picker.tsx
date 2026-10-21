'use client';

import { forwardRef, useState, type ReactNode } from 'react';
import { format, type Locale } from 'date-fns';
import { CalendarDays, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { Button } from './button';
import { Calendar, type CalendarLabels, type DateRange } from './calendar';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export interface DatePickerLabels {
  placeholder: string;
  clear: string;
  rangePlaceholder: string;
  /** Formats the selected date for the trigger. */
  formatDate: (date: Date, locale: Locale | undefined) => string;
}

const DEFAULT_LABELS: DatePickerLabels = {
  placeholder: 'Pick a date',
  clear: 'Clear date',
  rangePlaceholder: 'Pick a date range',
  formatDate: (date, locale) => format(date, 'd MMM yyyy', locale ? { locale } : undefined),
};

interface PickerBaseProps {
  min?: Date | undefined;
  max?: Date | undefined;
  disabledDate?: ((date: Date) => boolean) | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  locale?: Locale | undefined;
  labels?: Partial<DatePickerLabels> | undefined;
  calendarLabels?: Partial<CalendarLabels> | undefined;
  className?: string | undefined;
  id?: string | undefined;
  /** Rendered under the calendar (quick presets, "Apply" buttons). */
  footer?: ReactNode;
  today?: Date | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  'aria-describedby'?: string | undefined;
}

export interface DatePickerProps extends PickerBaseProps {
  value: Date | null;
  onValueChange: (date: Date | null) => void;
  clearable?: boolean | undefined;
}

const triggerClasses = cn(
  'border-input flex h-10 min-h-10 w-full items-center justify-start gap-2 rounded-md border bg-background px-3 text-left text-sm font-normal text-foreground shadow-xs',
  'hover:bg-background hover:text-foreground',
  'aria-invalid:border-destructive',
  'dark:bg-card',
);
/** Room for the clear button, which grows to a 44px target on touch. */
const clearableTriggerClasses = 'pr-9 pointer-coarse:pr-12';
const clearButtonClasses = 'absolute right-1 size-7 pointer-coarse:right-0 pointer-coarse:size-11';

/** Trigger + popover calendar. The value is a `Date`; format for display and for the API at the edges. */
export const DatePicker = forwardRef<HTMLButtonElement, DatePickerProps>(
  (
    {
      value,
      onValueChange,
      clearable = true,
      min,
      max,
      disabledDate,
      disabled,
      invalid,
      locale,
      labels: labelOverrides,
      calendarLabels,
      className,
      id,
      footer,
      today,
      ...aria
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const [open, setOpen] = useState(false);
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <div className={cn('relative flex w-full items-center', className)}>
          <PopoverTrigger asChild>
            <Button
              ref={ref}
              id={id}
              variant="outline"
              disabled={disabled}
              aria-invalid={invalid ? true : undefined}
              className={cn(triggerClasses, clearable && value && clearableTriggerClasses)}
              {...aria}
            >
              <CalendarDays className="text-muted-foreground" />
              {value ? (
                <span>{labels.formatDate(value, locale)}</span>
              ) : (
                <span className="text-muted-foreground">{labels.placeholder}</span>
              )}
            </Button>
          </PopoverTrigger>
          {clearable && value && !disabled ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={labels.clear}
              className={clearButtonClasses}
              onClick={() => onValueChange(null)}
            >
              <X />
            </Button>
          ) : null}
        </div>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            value={value}
            onValueChange={(date) => {
              onValueChange(date);
              if (date) setOpen(false);
            }}
            min={min}
            max={max}
            disabledDate={disabledDate}
            locale={locale}
            labels={calendarLabels}
            today={today}
          />
          {footer ? <div className="border-border border-t p-3">{footer}</div> : null}
        </PopoverContent>
      </Popover>
    );
  },
);
DatePicker.displayName = 'DatePicker';

export interface DateRangePickerProps extends PickerBaseProps {
  value: DateRange;
  onValueChange: (range: DateRange) => void;
  numberOfMonths?: 1 | 2 | undefined;
  /** Preset ranges rendered as quick picks. */
  presets?: readonly { label: string; range: () => DateRange }[] | undefined;
}

export const DateRangePicker = forwardRef<HTMLButtonElement, DateRangePickerProps>(
  (
    {
      value,
      onValueChange,
      numberOfMonths = 2,
      presets,
      min,
      max,
      disabledDate,
      disabled,
      invalid,
      locale,
      labels: labelOverrides,
      calendarLabels,
      className,
      id,
      footer,
      today,
      ...aria
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const [open, setOpen] = useState(false);
    const hasValue = Boolean(value.from);
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <div className={cn('relative flex w-full items-center', className)}>
          <PopoverTrigger asChild>
            <Button
              ref={ref}
              id={id}
              variant="outline"
              disabled={disabled}
              aria-invalid={invalid ? true : undefined}
              className={cn(triggerClasses, hasValue && clearableTriggerClasses)}
              {...aria}
            >
              <CalendarDays className="text-muted-foreground" />
              {value.from ? (
                <span>
                  {labels.formatDate(value.from, locale)}
                  {value.to ? ` – ${labels.formatDate(value.to, locale)}` : ''}
                </span>
              ) : (
                <span className="text-muted-foreground">{labels.rangePlaceholder}</span>
              )}
            </Button>
          </PopoverTrigger>
          {hasValue && !disabled ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={labels.clear}
              className={clearButtonClasses}
              onClick={() => onValueChange({ from: null, to: null })}
            >
              <X />
            </Button>
          ) : null}
        </div>
        <PopoverContent align="start" className="w-auto p-0">
          <div className="flex flex-col sm:flex-row">
            {presets && presets.length > 0 ? (
              <div className="border-border flex flex-row flex-wrap gap-1 border-b p-2 sm:w-36 sm:flex-col sm:border-r sm:border-b-0">
                {presets.map((preset) => (
                  <Button
                    key={preset.label}
                    variant="ghost"
                    size="sm"
                    className="justify-start"
                    onClick={() => onValueChange(preset.range())}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            ) : null}
            <Calendar
              mode="range"
              value={value}
              onValueChange={(range) => {
                onValueChange(range);
                if (range.from && range.to) setOpen(false);
              }}
              numberOfMonths={numberOfMonths}
              min={min}
              max={max}
              disabledDate={disabledDate}
              locale={locale}
              labels={calendarLabels}
              today={today}
            />
          </div>
          {footer ? <div className="border-border border-t p-3">{footer}</div> : null}
        </PopoverContent>
      </Popover>
    );
  },
);
DateRangePicker.displayName = 'DateRangePicker';
