'use client';

import { Toaster as SonnerToaster, toast, type ToasterProps as SonnerToasterProps } from 'sonner';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { touchHalo } from '../lib/touch-target';
import { useOptionalTheme } from './theme';
import { Spinner } from './spinner';

export { toast };
export type { ExternalToast, ToastT } from 'sonner';

export interface ToasterProps extends SonnerToasterProps {
  closeButtonLabel?: string | undefined;
}

const DEFAULT_CLOSE_LABEL = 'Dismiss notification';

/**
 * Themed sonner toaster. Mount once near the root. Toasts are `aria-live` regions by default.
 * Calls: `toast.success('Invoice sent')`, `toast.promise(save(), { loading, success, error })`.
 */
export function Toaster({
  closeButtonLabel = DEFAULT_CLOSE_LABEL,
  toastOptions,
  className,
  ...props
}: ToasterProps) {
  const theme = useOptionalTheme();
  return (
    <SonnerToaster
      theme={theme?.resolvedTheme ?? 'system'}
      position="bottom-right"
      closeButton
      gap={10}
      offset={16}
      mobileOffset={12}
      className={cn('toaster', className)}
      icons={{
        success: <CircleCheck className="text-success size-4" />,
        info: <Info className="text-info size-4" />,
        warning: <TriangleAlert className="text-warning size-4" />,
        error: <CircleAlert className="text-destructive size-4" />,
        loading: <Spinner size="sm" tone="muted" label="" />,
        close: <X className="size-3.5" />,
      }}
      toastOptions={{
        unstyled: true,
        closeButtonAriaLabel: closeButtonLabel,
        ...toastOptions,
        classNames: {
          toast: cn(
            'group/toast border-border bg-popover text-popover-foreground flex w-full items-start gap-3 rounded-xl border p-4 shadow-xl',
            'font-sans text-sm',
            'data-[type=success]:border-success/30 data-[type=error]:border-destructive/30 data-[type=warning]:border-warning/40 data-[type=info]:border-info/30',
          ),
          icon: 'mt-0.5 flex shrink-0 items-center justify-center',
          content: 'flex min-w-0 flex-1 flex-col gap-0.5',
          title: 'font-medium leading-5 text-foreground',
          description: 'text-sm text-muted-foreground',
          actionButton: cn(
            'bg-primary text-primary-foreground ml-auto inline-flex h-8 shrink-0 items-center rounded-md px-3 text-xs font-medium',
            'hover:bg-primary/90 focus-visible:ring-ring transition-colors outline-none focus-visible:ring-2',
          ),
          cancelButton: cn(
            'bg-muted inline-flex h-8 shrink-0 items-center rounded-md px-3 text-xs font-medium text-foreground',
            'hover:bg-muted/80 focus-visible:ring-ring transition-colors outline-none focus-visible:ring-2',
          ),
          closeButton: cn(
            'border-border bg-popover text-muted-foreground absolute -top-2 -left-2 flex size-6 items-center justify-center rounded-full border',
            'opacity-0 transition-opacity group-hover/toast:opacity-100 focus-visible:opacity-100',
            'focus-visible:ring-ring outline-none focus-visible:ring-2',
            'pointer-coarse:opacity-100',
            touchHalo,
          ),
          loader: 'flex items-center',
          ...toastOptions?.classNames,
        },
      }}
      {...props}
    />
  );
}
