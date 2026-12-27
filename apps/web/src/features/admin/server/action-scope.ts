import 'server-only';
import { type ActorContext } from '@pravah/kernel';
import { type PlatformAdminModule } from '@pravah/platform-admin';
import { type ActionContext } from '@/server/action';
import { type Container } from '@/server/container';
import { getPlatformAdmin } from './platform-admin';

export interface AdminActionScope {
  readonly ctx: ActorContext;
  readonly container: Container;
  readonly platformAdmin: PlatformAdminModule;
}

/**
 * What an admin Server Action works with. It does not 404 like the pages do: the use cases refuse
 * anyone who is not a signed-in platform admin (`UNAUTHENTICATED` / `FORBIDDEN`, translated by
 * `defineAction`), and every `admin_*` SQL function checks again.
 */
export async function adminActionScope(context: ActionContext): Promise<AdminActionScope> {
  const [actor, container, platformAdmin] = await Promise.all([
    context.actor(),
    context.container(),
    getPlatformAdmin(),
  ]);
  return { ctx: actor.ctx, container, platformAdmin };
}
