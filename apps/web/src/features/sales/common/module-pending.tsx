import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { PlugZap } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { Alert } from './alert';
import { type PendingModule } from './pending';

const MODULE_KEYS = {
  sales: 'sales',
  'orders-fulfillment': 'ordersFulfillment',
  payments: 'payments',
  rewards: 'rewards',
  engagement: 'engagement',
} as const satisfies Record<PendingModule, string>;

/** The translated name of a pending module ("Sales", "Orders and deliveries"). */
export function useModuleName(module: PendingModule): string {
  const t = useTranslations('dashboard.sales.pending.modules');
  return t(MODULE_KEYS[module]);
}

export interface ModulePendingStateProps {
  readonly module: PendingModule;
  /** What this section shows once connected ("Invoices", "Purchases"). */
  readonly section?: string | undefined;
  readonly size?: 'sm' | 'md' | 'lg' | undefined;
  readonly className?: string | undefined;
}

/**
 * Where a section's data comes from a module that is not wired into this build yet: says so
 * plainly, never an empty list that would read as "nothing here". Works in Server and Client
 * Components.
 */
export function ModulePendingState({
  module,
  section,
  size = 'md',
  className,
}: ModulePendingStateProps) {
  const t = useTranslations('dashboard.sales.pending');
  const name = useModuleName(module);
  return (
    <EmptyState
      size={size}
      className={cn('w-full', className)}
      icon={<PlugZap aria-hidden="true" />}
      title={section ? t('sectionTitle', { section }) : t('title')}
      description={t('description', { module: name })}
    />
  );
}

/** A one-line notice above a form whose save needs a pending module; the form still works. */
export function ModulePendingBanner({
  module,
  className,
}: {
  readonly module: PendingModule;
  readonly className?: string | undefined;
}) {
  const t = useTranslations('dashboard.sales.pending');
  const name = useModuleName(module);
  return (
    <Alert tone="info" className={className} title={t('bannerTitle')}>
      {t('banner', { module: name })}
    </Alert>
  );
}
