'use client';

import { forwardRef, useId, useState, type HTMLAttributes, type KeyboardEvent } from 'react';
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  isToday,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
  type Locale,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { Button } from './button';

export interface DateRange {
  from: Date | null;
  to: Date | null;
}

export interface CalendarLabels {
  previousMonth: string;
  nextMonth: string;
  today: string;
  /** Accessible name of a day cell. */
  day: (date: Date) => string;
  grid: string;
}

const DEFAULT_LABELS: CalendarLabels = {
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  today: 'Today',
  day: (date) => format(date, 'EEEE, d MMMM yyyy'),
  grid: 'Calendar',
};

interface CalendarBaseProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onSelect' | 'onChange'> {
  /** The month shown first; defaults to the selection or today. */
  defaultMonth?: Date | undefined;
  month?: Date | undefined;
  onMonthChange?: ((month: Date) => void) | undefined;
  min?: Date | undefined;
  max?: Date | undefined;
  disabledDate?: ((date: Date) => boolean) | undefined;
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | undefined;
  locale?: Locale | undefined;
  numberOfMonths?: 1 | 2 | undefined;
  labels?: Partial<CalendarLabels> | undefined;
  /** Injected "today" for deterministic rendering (tests, SSR). */
  today?: Date | undefined;
}

export interface SingleCalendarProps extends CalendarBaseProps {
  mode?: 'single' | undefined;
  value: Date | null;
  onValueChange: (date: Date | null) => void;
}

export interface RangeCalendarProps extends CalendarBaseProps {
  mode: 'range';
  value: DateRange;
  onValueChange: (range: DateRange) => void;
}

export type CalendarProps = SingleCalendarProps | RangeCalendarProps;

function isDisabled(date: Date, props: CalendarBaseProps): boolean {
  if (props.min && isBefore(startOfDay(date), startOfDay(props.min))) return true;
  if (props.max && isAfter(startOfDay(date), startOfDay(props.max))) return true;
  return props.disabledDate?.(date) ?? false;
}

function initialMonth(props: CalendarProps, today: Date): Date {
  if (props.month) return startOfMonth(props.month);
  if (props.defaultMonth) return startOfMonth(props.defaultMonth);
  const selected = props.mode === 'range' ? props.value.from : props.value;
  return startOfMonth(selected ?? today);
}

/**
 * Month grid with full keyboard navigation (arrows, Home/End, PageUp/PageDown) and single or range
 * selection. No extra dependency: date-fns only.
 */
export const Calendar = forwardRef<HTMLDivElement, CalendarProps>((props, ref) => {
  const {
    defaultMonth: _defaultMonth,
    month: controlledMonth,
    onMonthChange,
    min,
    max,
    disabledDate: _disabledDate,
    weekStartsOn = 1,
    locale,
    numberOfMonths = 1,
    labels: labelOverrides,
    today: todayProp,
    className,
    mode: _mode,
    value: _value,
    onValueChange: _onValueChange,
    ...rest
  } = props;
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const [now] = useState(() => todayProp ?? new Date());
  const today = todayProp ?? now;
  const [internalMonth, setInternalMonth] = useState(() => initialMonth(props, today));
  const month = controlledMonth ? startOfMonth(controlledMonth) : internalMonth;
  const setMonth = (next: Date) => {
    setInternalMonth(startOfMonth(next));
    onMonthChange?.(startOfMonth(next));
  };
  const [focused, setFocused] = useState<Date>(() => {
    const selected = props.mode === 'range' ? props.value.from : props.value;
    return selected ?? today;
  });
  const [hovered, setHovered] = useState<Date | null>(null);
  const gridId = useId();

  const selectDate = (date: Date) => {
    if (isDisabled(date, props)) return;
    if (props.mode === 'range') {
      const { from, to } = props.value;
      if (!from || (from && to)) {
        props.onValueChange({ from: date, to: null });
      } else if (isBefore(date, from)) {
        props.onValueChange({ from: date, to: from });
      } else {
        props.onValueChange({ from, to: date });
      }
    } else {
      props.onValueChange(props.value && isSameDay(props.value, date) ? null : date);
    }
  };

  const moveFocus = (next: Date) => {
    setFocused(next);
    if (
      !isSameMonth(next, month) &&
      !(numberOfMonths === 2 && isSameMonth(next, addMonths(month, 1)))
    ) {
      setMonth(next);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const handlers: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => startOfWeek(focused, { weekStartsOn }),
      End: () => endOfWeek(focused, { weekStartsOn }),
      PageUp: () => (event.shiftKey ? addMonths(focused, -12) : addMonths(focused, -1)),
      PageDown: () => (event.shiftKey ? addMonths(focused, 12) : addMonths(focused, 1)),
    };
    const handler = handlers[event.key];
    if (handler) {
      event.preventDefault();
      moveFocus(handler());
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectDate(focused);
    }
  };

  const rangePreview: DateRange | null =
    props.mode === 'range' && props.value.from && !props.value.to && hovered
      ? isBefore(hovered, props.value.from)
        ? { from: hovered, to: props.value.from }
        : { from: props.value.from, to: hovered }
      : null;

  const renderMonth = (monthDate: Date, index: number) => {
    const start = startOfWeek(startOfMonth(monthDate), { weekStartsOn });
    const end = endOfWeek(endOfMonth(monthDate), { weekStartsOn });
    const days = eachDayOfInterval({ start, end });
    const weekdays = days.slice(0, 7);
    return (
      <div
        key={index}
        className="w-full"
        role="grid"
        tabIndex={-1}
        aria-labelledby={`${gridId}-caption-${index}`}
        onKeyDown={onKeyDown}
      >
        <div className="mb-2 flex items-center justify-center">
          <span
            id={`${gridId}-caption-${index}`}
            className="text-sm font-semibold text-foreground"
            aria-live="polite"
          >
            {format(monthDate, 'MMMM yyyy', locale ? { locale } : undefined)}
          </span>
        </div>
        <div role="row" className="grid grid-cols-7">
          {weekdays.map((day) => (
            <span
              key={day.toISOString()}
              role="columnheader"
              aria-label={format(day, 'EEEE', locale ? { locale } : undefined)}
              className="text-2xs text-muted-foreground py-1 text-center font-medium uppercase"
            >
              {format(day, 'EEEEE', locale ? { locale } : undefined)}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-0.5">
          {days.map((date) => {
            const outside = !isSameMonth(date, monthDate);
            const disabled = isDisabled(date, props);
            const selectedSingle =
              props.mode !== 'range' && props.value !== null && isSameDay(props.value, date);
            const range = props.mode === 'range' ? props.value : null;
            const isFrom = range?.from ? isSameDay(range.from, date) : false;
            const isTo = range?.to ? isSameDay(range.to, date) : false;
            const inRange =
              range?.from && range.to
                ? isWithinInterval(date, {
                    start: startOfDay(range.from),
                    end: startOfDay(range.to),
                  })
                : rangePreview?.from && rangePreview.to
                  ? isWithinInterval(date, {
                      start: startOfDay(rangePreview.from),
                      end: startOfDay(rangePreview.to),
                    })
                  : false;
            const selected = selectedSingle || isFrom || isTo;
            const isFocused = isSameDay(focused, date);
            return (
              <div
                key={date.toISOString()}
                role="gridcell"
                aria-selected={selected || undefined}
                className={cn(
                  'relative flex justify-center py-px',
                  inRange && !outside && 'bg-primary/10',
                  inRange && isFrom && 'rounded-l-full',
                  inRange && isTo && 'rounded-r-full',
                )}
              >
                <button
                  type="button"
                  tabIndex={isFocused ? 0 : -1}
                  disabled={disabled}
                  aria-label={labels.day(date)}
                  aria-pressed={selected}
                  aria-current={isToday(date) ? 'date' : undefined}
                  data-outside={outside ? '' : undefined}
                  onClick={() => {
                    setFocused(date);
                    selectDate(date);
                  }}
                  onMouseEnter={() => setHovered(date)}
                  onMouseLeave={() => setHovered(null)}
                  onFocus={() => setFocused(date)}
                  className={cn(
                    'flex size-9 items-center justify-center rounded-full text-sm tabular-nums',
                    'duration-fast ease-standard transition-[background-color,color,transform]',
                    'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-background',
                    'hover:bg-muted active:scale-95 motion-reduce:active:scale-100',
                    outside && 'text-muted-foreground/50',
                    isToday(date) && !selected && 'text-primary font-semibold',
                    selected && 'bg-primary text-primary-foreground hover:bg-primary shadow-sm',
                    disabled && 'pointer-events-none opacity-30',
                  )}
                >
                  {format(date, 'd')}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const canGoPrev = !min || isAfter(startOfMonth(month), startOfMonth(min));
  const canGoNext =
    !max || isBefore(endOfMonth(addMonths(month, numberOfMonths - 1)), endOfMonth(max));

  return (
    <div
      ref={ref}
      role="group"
      aria-label={labels.grid}
      className={cn('inline-flex flex-col gap-3 p-3', className)}
      {...rest}
    >
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={labels.previousMonth}
          disabled={!canGoPrev}
          onClick={() => setMonth(subMonths(month, 1))}
        >
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => moveFocus(today)}>
          {labels.today}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={labels.nextMonth}
          disabled={!canGoNext}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      <div className={cn('flex gap-6', numberOfMonths === 2 && 'flex-col sm:flex-row')}>
        {Array.from({ length: numberOfMonths }, (_, index) =>
          renderMonth(addMonths(month, index), index),
        )}
      </div>
    </div>
  );
});
Calendar.displayName = 'Calendar';
