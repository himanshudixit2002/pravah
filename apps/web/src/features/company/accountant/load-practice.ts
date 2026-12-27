import 'server-only';
import { requireSignedInActor, getRequestActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { QueryFailedError } from '@/server/query';
import { hasPermission } from '@pravah/kernel';
import { ROUTES } from '@/lib/routing/paths';
import { sortClients, type ClientRow } from './practice';

/**
 * Every business the signed-in user keeps books for (any membership with `ledger.view`), each with
 * accounting's status flags read under that business's own membership.
 */
export async function loadPractice(): Promise<{ readonly clients: readonly ClientRow[] }> {
  const actor = await requireSignedInActor(ROUTES.accountant);
  const container = await getContainer();
  const { accounting } = container;
  const memberships = await container.organizations.queries.listMyOrganizations.execute(actor.ctx);
  if (!memberships.ok) throw new QueryFailedError(memberships.error.code);
  const rows = await Promise.all(
    memberships.value
      .filter((org) => org.status !== 'closed')
      .map(async (org): Promise<ClientRow | null> => {
        const member = await getRequestActor(org.slug);
        if (!hasPermission(member.ctx, 'ledger.view')) return null;
        const status = await accounting.queries.getAccountingStatus.execute({}, member.ctx);
        if (!status.ok) {
          container.platform.logger.warn('accountant status unavailable', {
            organization: org.organizationId,
            code: status.error.code,
          });
        }
        return {
          slug: org.slug,
          name: org.displayName,
          roleKey: org.roleKey,
          planCode: org.planCode,
          status: status.ok ? status.value : null,
        };
      }),
  );
  return { clients: sortClients(rows.filter((row): row is ClientRow => row !== null)) };
}
