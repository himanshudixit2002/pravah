import 'server-only';
import { type JournalDto } from '@pravah/accounting';
import { hasPermission } from '@pravah/kernel';
import { ROUTES } from '@/lib/routing/paths';
import { getRequestActor, requireSignedInActor } from '@/server/actor';
import { getContainer } from '@/server/container';
import { QueryFailedError } from '@/server/query';

export interface PendingJournal {
  readonly clientSlug: string;
  readonly clientName: string;
  readonly journal: JournalDto;
}

const PER_CLIENT = 20;

/**
 * Journals waiting for a checker across every client, newest first: what an accountant raises
 * questions about today.
 *
 * TODO(later-accountant-queries): threaded questions on any transaction (`accountant_queries`)
 * need a table and use cases in the accounting module; until they exist this view is read-only.
 */
export async function loadPendingJournals(): Promise<readonly PendingJournal[]> {
  const actor = await requireSignedInActor(ROUTES.accountant);
  const container = await getContainer();
  const { accounting } = container;
  const memberships = await container.organizations.queries.listMyOrganizations.execute(actor.ctx);
  if (!memberships.ok) throw new QueryFailedError(memberships.error.code);
  const perClient = await Promise.all(
    memberships.value.map(async (org): Promise<PendingJournal[]> => {
      const member = await getRequestActor(org.slug);
      if (!hasPermission(member.ctx, 'ledger.view')) return [];
      const page = await accounting.queries.listJournals.execute(
        { status: 'pending_approval', limit: PER_CLIENT },
        member.ctx,
      );
      if (!page.ok) {
        container.platform.logger.warn('pending journals unavailable', {
          organization: org.organizationId,
          code: page.error.code,
        });
        return [];
      }
      return page.value.items.map((journal) => ({
        clientSlug: org.slug,
        clientName: org.displayName,
        journal,
      }));
    }),
  );
  return perClient
    .flat()
    .sort((a, b) => b.journal.journalDate.localeCompare(a.journal.journalDate));
}
