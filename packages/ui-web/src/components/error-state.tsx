'use client';

import { forwardRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { CircleAlert, RotateCw } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { Button } from './button';

export interface ErrorStateLabels {
  title: string;
  description: string;
  retry: string;
  details: string;
}

const DEFAULT_LABELS: ErrorStateLabels = {
  title: 'Something went wrong',
  description: 'We could not load this. Check your connection and try again.',
  retry: 'Try again',
  details: 'Details',
};

export interface ErrorStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode;
  description?: ReactNode;
  /** Awaited; the button is busy until the promise settles. */
  onRetry?: (() => void | Promise<void>) | undefined;
  labels?: Partial<ErrorStateLabels> | undefined;
  /** A technical detail shown in a collapsed `<details>` for support tickets. */
  detail?: string | undefined;
  size?: 'sm' | 'md' | undefined;
}

export const ErrorState = forwardRef<HTMLDivElement, ErrorStateProps>(
  (
    {
      title,
      description,
      onRetry,
      labels: labelOverrides,
      detail,
      size = 'md',
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const [retrying, setRetrying] = useState(false);
    const retry = async () => {
      if (!onRetry) return;
      setRetrying(true);
      try {
        await onRetry();
      } finally {
        setRetrying(false);
      }
    };
    return (
      <div
        ref={ref}
        role="alert"
        className={cn(
          'border-destructive/30 bg-destructive/5 flex flex-col items-center justify-center rounded-xl border text-center',
          size === 'sm' ? 'gap-2 px-4 py-8' : 'gap-3 px-6 py-12',
          className,
        )}
        {...props}
      >
        <div
          aria-hidden="true"
          className="bg-destructive/10 text-destructive flex size-12 items-center justify-center rounded-full [&_svg]:size-6"
        >
          <CircleAlert />
        </div>
        <div className="max-w-sm space-y-1">
          <h3 className="font-display text-base font-semibold text-foreground">
            {title ?? labels.title}
          </h3>
          <p className="text-muted-foreground text-sm">{description ?? labels.description}</p>
        </div>
        {onRetry ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void retry()}
            loading={retrying}
            leadingIcon={<RotateCw />}
          >
            {labels.retry}
          </Button>
        ) : null}
        {detail ? (
          <details className="mt-2 max-w-md text-left">
            <summary className="text-muted-foreground cursor-pointer text-xs">
              {labels.details}
            </summary>
            <pre className="bg-muted text-2xs text-muted-foreground mt-2 overflow-x-auto rounded-md p-3 font-mono">
              {detail}
            </pre>
          </details>
        ) : null}
      </div>
    );
  },
);
ErrorState.displayName = 'ErrorState';
