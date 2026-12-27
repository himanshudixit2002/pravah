import { PlugZap } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';

export type PendingModule = 'rewards' | 'engagement';

/**
 * What a growth screen shows while its module is not connected to the app yet (the composition
 * root wires the rewards and engagement modules in item 16): an honest explanation, never sample
 * numbers dressed up as the business's data.
 */
export async function ModulePending({ module }: { readonly module: PendingModule }) {
  const t = await getTranslations('dashboard.growth.pending');
  return (
    <EmptyPageState
      icon={<PlugZap />}
      title={t(`${module}.title`)}
      description={t(`${module}.description`)}
    />
  );
}
