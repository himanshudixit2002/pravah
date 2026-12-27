'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Progress } from '@pravah/ui-web/components/progress';
import { Check, ChevronDown, Circle, ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { type StepState, type WizardStepKey } from '../lib/steps';

export interface ProgressChecklistProps {
  readonly states: readonly StepState[];
  readonly current: WizardStepKey;
  readonly percent: number;
  /** Opens a step; undefined for steps that cannot be opened right now. */
  readonly onOpen: (key: WizardStepKey) => void;
  readonly canOpen: (key: WizardStepKey) => boolean;
}

function StatusIcon({ status, current }: { status: StepState['status']; current: boolean }) {
  if (status === 'done') {
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
      </span>
    );
  }
  if (status === 'later') {
    return (
      <span className="flex size-6 items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
        <ExternalLink aria-hidden="true" className="size-3" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        'flex size-6 items-center justify-center rounded-full border',
        current ? 'border-primary text-primary' : 'border-border text-muted-foreground',
      )}
    >
      <Circle aria-hidden="true" className={cn('size-2', current && 'fill-current')} />
    </span>
  );
}

/**
 * The progress checklist beside the step: the organizations checklist's percentage, every step
 * with its state, required steps marked. Collapsed to a summary on narrow screens.
 */
export function ProgressChecklist({
  states,
  current,
  percent,
  onOpen,
  canOpen,
}: ProgressChecklistProps) {
  const t = useTranslations('onboarding');
  const [expanded, setExpanded] = useState(false);
  const index = states.findIndex((state) => state.key === current);
  return (
    <nav aria-label={t('progress.label')} className="grid content-start gap-4">
      <div className="grid gap-2">
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="font-medium">{t('progress.label')}</span>
          <span className="text-muted-foreground tabular-nums">
            {t('progress.percent', { percent })}
          </span>
        </div>
        <Progress value={percent} aria-label={t('progress.label')} />
      </div>
      <button
        type="button"
        className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-left text-sm @3xl:hidden"
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <span>
          {t('progress.stepOf', { index: index + 1, total: states.length })}:{' '}
          <span className="font-medium">{t(`steps.${current}.title`)}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn('size-4 transition-transform', expanded && 'rotate-180')}
        />
      </button>
      <ol className={cn('grid gap-1', !expanded && 'hidden @3xl:grid')}>
        {states.map((state) => {
          const isCurrent = state.key === current;
          const openable = canOpen(state.key) && !isCurrent;
          const body = (
            <>
              <StatusIcon status={state.status} current={isCurrent} />
              <span className="flex-1 truncate">{t(`steps.${state.key}.title`)}</span>
              {state.required && state.status !== 'done' ? (
                <Badge variant="outline" className="shrink-0">
                  {t('progress.required')}
                </Badge>
              ) : null}
              {state.status === 'later' ? (
                <span className="sr-only">{t('progress.later')}</span>
              ) : null}
              {state.status === 'done' ? (
                <span className="sr-only">{t('progress.done')}</span>
              ) : null}
            </>
          );
          const className = cn(
            'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm',
            isCurrent ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground',
          );
          return (
            <li key={state.key} aria-current={isCurrent ? 'step' : undefined}>
              {openable ? (
                <button
                  type="button"
                  className={cn(
                    className,
                    'outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                  onClick={() => onOpen(state.key)}
                >
                  {body}
                </button>
              ) : (
                <div className={className}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
