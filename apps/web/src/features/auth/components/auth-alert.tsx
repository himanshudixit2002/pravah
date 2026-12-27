import { CircleAlert, CircleCheck } from 'lucide-react';
import { type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface AuthAlertProps {
  readonly tone: 'error' | 'success';
  readonly children: ReactNode;
  readonly className?: string;
}

/** A short inline notice inside an auth card (an expired link, a code that was sent). */
export function AuthAlert({ tone, children, className }: AuthAlertProps) {
  const Icon = tone === 'error' ? CircleAlert : CircleCheck;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'mb-5 flex items-start gap-2 rounded-lg border p-3 text-sm',
        tone === 'error'
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-success/30 bg-success/5 text-success',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
