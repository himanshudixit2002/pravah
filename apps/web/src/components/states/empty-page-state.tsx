import { cn } from '@/lib/cn';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { type ReactNode } from 'react';

export interface EmptyPageStateProps {
  readonly icon?: ReactNode;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  /** Primary next step, usually a link styled as a button. */
  readonly action?: ReactNode;
  readonly secondaryAction?: ReactNode;
  readonly className?: string;
}

/**
 * A whole page with nothing to show yet (no records, no access to a section, a section still being
 * built): centred, generous, always with a next step when there is one.
 */
export function EmptyPageState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  className,
}: EmptyPageStateProps) {
  return (
    <div className={cn('flex flex-1 items-center justify-center py-10 sm:py-16', className)}>
      <EmptyState
        size="lg"
        className="w-full max-w-2xl"
        icon={icon}
        title={title}
        description={description}
        action={action}
        secondaryAction={secondaryAction}
      />
    </div>
  );
}
