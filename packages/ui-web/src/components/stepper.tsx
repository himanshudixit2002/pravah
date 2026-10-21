'use client';

import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';

export type StepStatus = 'complete' | 'current' | 'upcoming' | 'error';

export interface StepperStep {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Optional override; otherwise derived from `activeIndex`. */
  status?: StepStatus | undefined;
}

export interface StepperLabels {
  step: (index: number, total: number) => string;
  complete: string;
  current: string;
  error: string;
}

const DEFAULT_LABELS: StepperLabels = {
  step: (index, total) => `Step ${index} of ${total}`,
  complete: 'Completed',
  current: 'Current step',
  error: 'Needs attention',
};

export interface StepperProps extends HTMLAttributes<HTMLOListElement> {
  steps: readonly StepperStep[];
  /** Index of the current step; earlier steps are complete, later ones upcoming. */
  activeIndex: number;
  orientation?: 'horizontal' | 'vertical' | undefined;
  /** Allow jumping to completed steps. */
  onStepClick?: ((index: number) => void) | undefined;
  labels?: Partial<StepperLabels> | undefined;
}

function statusOf(step: StepperStep, index: number, activeIndex: number): StepStatus {
  if (step.status) return step.status;
  if (index < activeIndex) return 'complete';
  if (index === activeIndex) return 'current';
  return 'upcoming';
}

/** Progress through a multi-step flow (onboarding, campaign builder, checkout). */
export const Stepper = forwardRef<HTMLOListElement, StepperProps>(
  (
    {
      steps,
      activeIndex,
      orientation = 'horizontal',
      onStepClick,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const vertical = orientation === 'vertical';
    return (
      <ol
        ref={ref}
        className={cn('flex', vertical ? 'flex-col gap-0' : 'w-full items-start', className)}
        aria-label={labels.step(activeIndex + 1, steps.length)}
        {...props}
      >
        {steps.map((step, index) => {
          const status = statusOf(step, index, activeIndex);
          const last = index === steps.length - 1;
          const clickable = Boolean(onStepClick) && status === 'complete';
          const indicator = (
            <span
              aria-hidden="true"
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                'duration-base ease-emphasized transition-[background-color,border-color,color,transform]',
                status === 'complete' && 'border-primary bg-primary text-primary-foreground',
                status === 'current' && 'border-primary text-primary shadow-glow bg-background',
                status === 'upcoming' && 'border-border text-muted-foreground bg-background',
                status === 'error' &&
                  'border-destructive bg-destructive text-destructive-foreground',
              )}
            >
              {status === 'complete' ? (
                <Check className="size-4" strokeWidth={3} />
              ) : status === 'error' ? (
                <X className="size-4" strokeWidth={3} />
              ) : (
                (step.icon ?? index + 1)
              )}
            </span>
          );
          const text = (
            <span className={cn('grid gap-0.5', vertical ? 'pb-8' : 'mt-2 text-center')}>
              <span
                className={cn(
                  'text-sm font-medium',
                  status === 'upcoming' ? 'text-muted-foreground' : 'text-foreground',
                )}
              >
                {step.title}
              </span>
              {step.description ? (
                <span className="text-muted-foreground text-xs">{step.description}</span>
              ) : null}
              <span className="sr-only">
                {status === 'complete'
                  ? labels.complete
                  : status === 'current'
                    ? labels.current
                    : status === 'error'
                      ? labels.error
                      : ''}
              </span>
            </span>
          );
          const connector = last ? null : (
            <span
              aria-hidden="true"
              className={cn(
                'bg-border duration-base transition-colors',
                vertical
                  ? 'absolute top-9 left-4 h-[calc(100%-2.5rem)] w-0.5 -translate-x-1/2'
                  : 'mt-4 h-0.5 flex-1',
                index < activeIndex && 'bg-primary',
              )}
            />
          );
          return (
            <li
              key={step.id}
              aria-current={status === 'current' ? 'step' : undefined}
              className={cn(
                'relative flex',
                vertical ? 'gap-4' : 'flex-1 flex-col items-center',
                !vertical && !last && 'after:hidden',
              )}
            >
              {vertical ? (
                <>
                  {clickable ? (
                    <button
                      type="button"
                      className="focus-visible:ring-ring rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                      onClick={() => onStepClick?.(index)}
                    >
                      {indicator}
                    </button>
                  ) : (
                    indicator
                  )}
                  {connector}
                  {text}
                </>
              ) : (
                <>
                  <div className="flex w-full items-center">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-0.5 flex-1',
                        index === 0
                          ? 'bg-transparent'
                          : index <= activeIndex
                            ? 'bg-primary'
                            : 'bg-border',
                      )}
                    />
                    {clickable ? (
                      <button
                        type="button"
                        className="focus-visible:ring-ring rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                        onClick={() => onStepClick?.(index)}
                      >
                        {indicator}
                      </button>
                    ) : (
                      indicator
                    )}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-0.5 flex-1',
                        last ? 'bg-transparent' : index < activeIndex ? 'bg-primary' : 'bg-border',
                      )}
                    />
                  </div>
                  {text}
                </>
              )}
            </li>
          );
        })}
      </ol>
    );
  },
);
Stepper.displayName = 'Stepper';
