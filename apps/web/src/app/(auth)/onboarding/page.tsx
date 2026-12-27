import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { env } from '@/env';
import { OnboardingWizard } from '@/features/onboarding/components/onboarding-wizard';
import { loadOnboarding } from '@/features/onboarding/server/load';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('onboarding.meta');
  return { title: t('title'), robots: { index: false } };
}

function single(value: string | string[] | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first && first.length > 0 ? first : null;
}

/**
 * The business set-up wizard (`?org=` the business, `?step=` the step, `?new=1` another business,
 * `?plan=` a plan preselected from pricing). The server picks the step and loads its data; the
 * proxy and `loadOnboarding` both require a signed-in user.
 */
export default async function OnboardingPage({ searchParams }: PageProps<'/onboarding'>) {
  const params = await searchParams;
  const view = await loadOnboarding({
    org: single(params.org),
    step: single(params.step),
    fresh: single(params.new) === '1',
    plan: single(params.plan),
  });
  return (
    <OnboardingWizard
      key={`${view.organization?.slug ?? 'new'}:${view.current}`}
      view={view}
      storefrontPrefix={`${new URL(env.NEXT_PUBLIC_APP_URL).host}/b/`}
    />
  );
}
