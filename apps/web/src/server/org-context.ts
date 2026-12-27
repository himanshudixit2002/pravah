import 'server-only';
import { type ActorContext } from '@pravah/kernel';
import { getRequestActor } from './actor';
import { getContainer } from './container';

/**
 * The request actor's context inside an organization known by id (adapters receive ids, routes
 * carry slugs), or null when the signed-in user is not an active member of it.
 */
export async function orgContextById(organizationId: string): Promise<ActorContext | null> {
  const [signedIn, { organizations }] = await Promise.all([getRequestActor(), getContainer()]);
  if (!signedIn.session) return null;
  const mine = await organizations.queries.listMyOrganizations.execute(signedIn.ctx);
  if (!mine.ok) return null;
  const slug = mine.value.find((org) => org.organizationId === organizationId)?.slug;
  if (slug === undefined) return null;
  const actor = await getRequestActor(slug);
  return actor.membership?.status === 'active' ? actor.ctx : null;
}
