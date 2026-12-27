'use client';

import { type ReportScheduleDto } from '@pravah/reporting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { TagInput } from '@pravah/ui-web/components/tag-input';
import { toast } from '@pravah/ui-web/components/toaster';
import { CalendarClock, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useOptimistic, useState, useTransition } from 'react';
import { useActionRunner } from '@/features/accounting/shared/use-action';
import { deleteReportSchedule, scheduleReport, setReportScheduleActive } from '../server/actions';

type ScheduleRow = ReportScheduleDto & { readonly reportTitle: string };

const CADENCES = ['daily', 'weekly', 'monthly'] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Scheduled email deliveries: pause, resume or delete, each reflected at once. */
export function SchedulesPanel({
  orgSlug,
  schedules,
}: {
  readonly orgSlug: string;
  readonly schedules: readonly ScheduleRow[];
}) {
  const t = useTranslations('dashboard.reports.schedules');
  const format = useFormatter();
  type Patch = { readonly id: string; readonly active?: boolean; readonly removed?: boolean };
  const [visible, patch] = useOptimistic(schedules, (current, change: Patch) =>
    current
      .filter((schedule) => !(change.removed && schedule.id === change.id))
      .map((schedule) =>
        schedule.id === change.id && change.active !== undefined
          ? { ...schedule, isActive: change.active }
          : schedule,
      ),
  );
  const [, startTransition] = useTransition();
  if (visible.length === 0) return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  return (
    <ul className="divide-y divide-border">
      {visible.map((schedule) => (
        <li
          key={schedule.id}
          className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        >
          <div className="grid min-w-0 gap-0.5">
            <span className="truncate text-sm font-medium">{schedule.name}</span>
            <span className="truncate text-xs text-muted-foreground">
              {schedule.reportTitle} · {t(`cadences.${schedule.cadence}`)} ·{' '}
              {t('recipients', { count: schedule.recipients.length })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('nextRun', {
                date: format.dateTime(new Date(schedule.nextRunAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: schedule.timeZone,
                }),
              })}
              {schedule.lastStatus === 'failed' ? (
                <Badge variant="destructive" size="sm" className="ms-2">
                  {t('lastFailed')}
                </Badge>
              ) : null}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              checked={schedule.isActive}
              aria-label={
                schedule.isActive
                  ? t('pause', { name: schedule.name })
                  : t('resume', { name: schedule.name })
              }
              onCheckedChange={(active) =>
                startTransition(async () => {
                  patch({ id: schedule.id, active });
                  const result = await setReportScheduleActive({
                    orgSlug,
                    input: { scheduleId: schedule.id, active, expectedVersion: schedule.version },
                  });
                  if (!result.ok) toast.error(result.error.message);
                })
              }
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('delete', { name: schedule.name })}
              onClick={() =>
                startTransition(async () => {
                  patch({ id: schedule.id, removed: true });
                  const result = await deleteReportSchedule({
                    orgSlug,
                    input: { scheduleId: schedule.id },
                  });
                  if (result.ok) toast.success(t('deleted'));
                  else toast.error(result.error.message);
                })
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Schedules a report with its current parameters for email delivery (CSV, by the worker). */
export function ScheduleReportButton({
  orgSlug,
  reportId,
  reportTitle,
  params,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly reportId: string;
  readonly reportTitle: string;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.reports.schedules');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(reportTitle);
  const [cadence, setCadence] = useState<(typeof CADENCES)[number]>('weekly');
  const [hour, setHour] = useState<number | null>(9);
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [dayOfMonth, setDayOfMonth] = useState<number | null>(1);
  const [recipients, setRecipients] = useState<string[]>([]);
  const { pending, run } = useActionRunner();
  const validRecipients = recipients.length > 0 && recipients.every((email) => EMAIL.test(email));
  const weekdays = ['0', '1', '2', '3', '4', '5', '6'] as const;
  return (
    <>
      <Button variant="outline" leadingIcon={<CalendarClock />} onClick={() => setOpen(true)}>
        {t('schedule')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('scheduleTitle')}</DialogTitle>
            <DialogDescription>{t('scheduleDescription')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              run(
                () =>
                  scheduleReport({
                    orgSlug,
                    input: {
                      reportId,
                      name: name.trim(),
                      params,
                      format: 'csv',
                      cadence,
                      hour: hour ?? 9,
                      minute: 0,
                      dayOfWeek: cadence === 'weekly' ? Number(dayOfWeek) : null,
                      dayOfMonth: cadence === 'monthly' ? (dayOfMonth ?? 1) : null,
                      timeZone,
                      recipients,
                    },
                  }),
                { success: t('scheduled'), onSuccess: () => setOpen(false) },
              );
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-name`}>{t('name')}</Label>
              <Input
                id={`${id}-name`}
                value={name}
                maxLength={200}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-cadence`}>{t('cadence')}</Label>
                <SimpleSelect
                  id={`${id}-cadence`}
                  value={cadence}
                  onValueChange={(value) => setCadence(value as (typeof CADENCES)[number])}
                  options={CADENCES.map((value) => ({ value, label: t(`cadences.${value}`) }))}
                />
              </div>
              {cadence === 'weekly' ? (
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-weekday`}>{t('dayOfWeek')}</Label>
                  <SimpleSelect
                    id={`${id}-weekday`}
                    value={dayOfWeek}
                    onValueChange={setDayOfWeek}
                    options={weekdays.map((value) => ({ value, label: t(`weekdays.${value}`) }))}
                  />
                </div>
              ) : null}
              {cadence === 'monthly' ? (
                <div className="grid gap-1.5">
                  <Label htmlFor={`${id}-monthday`}>{t('dayOfMonth')}</Label>
                  <NumberInput
                    id={`${id}-monthday`}
                    value={dayOfMonth}
                    onValueChange={setDayOfMonth}
                    min={1}
                    max={31}
                    precision={0}
                  />
                </div>
              ) : null}
              <div className="grid gap-1.5">
                <Label htmlFor={`${id}-hour`}>{t('hour')}</Label>
                <NumberInput
                  id={`${id}-hour`}
                  value={hour}
                  onValueChange={setHour}
                  min={0}
                  max={23}
                  precision={0}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-recipients`}>{t('recipientsLabel')}</Label>
              <TagInput
                id={`${id}-recipients`}
                value={recipients}
                onChange={setRecipients}
                max={20}
                validate={(tag) => (EMAIL.test(tag) ? null : t('recipientsInvalid'))}
                labels={{
                  placeholder: t('recipientsPlaceholder'),
                  remove: (tag) => t('removeRecipient', { email: tag }),
                  limitReached: (max) => t('recipientsLimit', { max }),
                }}
              />
              {recipients.length > 0 && !validRecipients ? (
                <p role="alert" className="text-xs text-destructive">
                  {t('recipientsInvalid')}
                </p>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{t('formatNote')}</p>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                disabled={!validRecipients || name.trim() === ''}
                loading={pending}
              >
                {t('confirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
