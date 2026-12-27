import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type AlertTone = 'info' | 'success' | 'warning' | 'destructive';

const TONES: Record<AlertTone, { readonly icon: typeof Info; readonly className: string }> = {
  info: { icon: Info, className: 'border-info/30 bg-info/5 text-foreground [&>svg]:text-info' },
  success: {
    icon: CircleCheck,
    className: 'border-success/30 bg-success/5 text-foreground [&>svg]:text-success',
  },
  warning: {
    icon: TriangleAlert,
    className: 'border-warning/40 bg-warning/10 text-foreground [&>svg]:text-warning',
  },
  destructive: {
    icon: CircleAlert,
    className: 'border-destructive/30 bg-destructive/5 text-destructive',
  },
};

export interface AlertProps {
  readonly tone: AlertTone;
  readonly title?: ReactNode;
  readonly children?: ReactNode;
  /** Trailing actions (a retry or "open" button). */
  readonly action?: ReactNode;
  readonly className?: string | undefined;
}

/**
 * An inline notice inside a page or dialog: offline, a pending module, a rejected voucher code.
 * Errors and warnings are announced (`role="alert"`), the rest politely (`role="status"`).
 */
export function Alert({ tone, title, children, action, className }: AlertProps) {
  const { icon: Icon, className: toneClass } = TONES[tone];
  return (
    <div
      role={tone === 'destructive' || tone === 'warning' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border p-3 text-sm', toneClass, className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-muted-foreground">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
