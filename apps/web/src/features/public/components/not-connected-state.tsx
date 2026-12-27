import { cn } from '@/lib/cn';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface NotConnectedStateProps {
  /** The section's name ("Live offers"); omitted for a whole page. */
  readonly section?: string;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly className?: string;
}

/**
 * Shown where a section's module is not wired into this build yet (`Loaded` status
 * `not-connected`): honest about it, never an empty result that would read as "nothing here".
 */
export function NotConnectedState({ section, size = 'md', className }: NotConnectedStateProps) {
  const t = useTranslations('public.common.notConnected');
  return (
    <EmptyState
      size={size}
      className={cn('w-full', className)}
      icon={<Sparkles aria-hidden="true" />}
      title={t('title')}
      description={section ? t('section', { section }) : t('description')}
    />
  );
}
