'use client';

import { type FiscalYearDto, type PeriodDto } from '@pravah/accounting';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { Lock, LockOpen } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useOptimistic, useTransition } from 'react';
import { cn } from '@/lib/cn';
import { lockPeriod, unlockPeriod } from '../server/actions/periods';
import { CloseYearWizard, type CloseYearReview } from './close-year-wizard';

export interface PeriodsBoardProps {
  readonly orgSlug: string;
  readonly fiscalYears: readonly FiscalYearDto[];
  readonly periods: readonly PeriodDto[];
  readonly today: string;
  /** `period.lock` on a plan with full accounting. */
  readonly canLock: boolean;
  /** What the year-end wizard shows per open fiscal year (by id). */
  readonly reviews: Readonly<Record<string, CloseYearReview>>;
}

type PeriodPatch = { readonly periodId: string; readonly status: PeriodDto['status'] };

function applyPatch(periods: readonly PeriodDto[], patch: PeriodPatch): PeriodDto[] {
  return periods.map((period) =>
    period.id === patch.periodId ? { ...period, status: patch.status } : period,
  );
}

/**
 * Fiscal years with their months. Locking a month stops anything posting into it (automatic
 * postings included) until it is unlocked; the badge flips at once while the server confirms.
 */
export function PeriodsBoard({
  orgSlug,
  fiscalYears,
  periods,
  today,
  canLock,
  reviews,
}: PeriodsBoardProps) {
  const t = useTranslations('dashboard.accounting.periods');
  const format = useFormatter();
  const [optimistic, patch] = useOptimistic(periods, applyPatch);
  const [pending, startTransition] = useTransition();

  const toggle = (period: PeriodDto) => {
    const next = period.status === 'open' ? 'locked' : 'open';
    startTransition(async () => {
      patch({ periodId: period.id, status: next });
      const action = next === 'locked' ? lockPeriod : unlockPeriod;
      const result = await action({ orgSlug, input: { periodId: period.id } });
      if (result.ok) toast.success(next === 'locked' ? t('lockedToast') : t('unlockedToast'));
      else toast.error(result.error.message);
    });
  };

  const monthLabel = (period: PeriodDto) =>
    format.dateTime(new Date(`${period.startDate}T00:00:00Z`), {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

  return (
    <div className="grid gap-6">
      {fiscalYears.map((year) => {
        const months = optimistic
          .filter((period) => period.fiscalYearId === year.id)
          .sort((a, b) => a.startDate.localeCompare(b.startDate));
        const review = reviews[year.id];
        return (
          <section
            key={year.id}
            aria-labelledby={`fy-${year.id}`}
            className="rounded-xl border border-border bg-card"
          >
            <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid gap-1">
                <h2
                  id={`fy-${year.id}`}
                  className="flex flex-wrap items-center gap-2 text-base font-semibold"
                >
                  {t('fiscalYear', { label: year.label })}
                  <Badge variant={year.status === 'closed' ? 'secondary' : 'success'}>
                    {t(`yearStatus.${year.status}`)}
                  </Badge>
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {year.startDate} – {year.endDate}
                </p>
              </div>
              {year.status === 'open' && canLock && review ? (
                <CloseYearWizard orgSlug={orgSlug} fiscalYear={year} review={review} />
              ) : null}
            </div>
            <ul className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {months.map((period) => {
                const past = period.endDate < today;
                const current = period.startDate <= today && today <= period.endDate;
                const locked = period.status === 'locked';
                return (
                  <li
                    key={period.id}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-lg border p-3',
                      locked ? 'border-border bg-muted/40' : 'border-border',
                      current && 'ring-2 ring-primary/30',
                    )}
                    aria-label={monthLabel(period)}
                  >
                    <span className="grid gap-1">
                      <span className="text-sm font-medium">{monthLabel(period)}</span>
                      <span className="flex flex-wrap gap-1">
                        {locked ? (
                          <Badge variant="secondary" size="sm" icon={<Lock />}>
                            {t('locked')}
                          </Badge>
                        ) : (
                          <Badge variant={past ? 'warning' : 'outline'} size="sm">
                            {past ? t('openPast') : t('open')}
                          </Badge>
                        )}
                        {current ? (
                          <Badge variant="info" size="sm">
                            {t('current')}
                          </Badge>
                        ) : null}
                      </span>
                    </span>
                    {canLock && year.status === 'open' ? (
                      <Button
                        variant={locked ? 'ghost' : 'outline'}
                        size="sm"
                        leadingIcon={locked ? <LockOpen /> : <Lock />}
                        disabled={pending}
                        onClick={() => toggle(period)}
                        aria-label={
                          locked
                            ? t('unlockMonth', { month: monthLabel(period) })
                            : t('lockMonth', { month: monthLabel(period) })
                        }
                      >
                        {locked ? t('unlock') : t('lock')}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
