import { hasPermission, type ActorContext } from '@pravah/kernel';
import { Button } from '@pravah/ui-web';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { DASHBOARD_CREATE_ACTIONS, dashboardBase } from '@/navigation/dashboard';

/** The "create anything" shortcuts the member may use, as buttons on the home page. */
export async function QuickActions({
  orgSlug,
  ctx,
}: {
  readonly orgSlug: string;
  readonly ctx: ActorContext;
}) {
  const t = await getTranslations('nav.dashboard.create');
  const base = dashboardBase(orgSlug);
  const actions = DASHBOARD_CREATE_ACTIONS.filter(
    (action) => action.permission === undefined || hasPermission(ctx, action.permission),
  );
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((action) => {
        const Icon = action.icon;
        return (
          <Button key={action.key} asChild variant="outline" size="sm" leadingIcon={<Icon />}>
            <Link href={`${base}/${action.segment ?? ''}` as Route}>{t(action.key)}</Link>
          </Button>
        );
      })}
    </div>
  );
}
