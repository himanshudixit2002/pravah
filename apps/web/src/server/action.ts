import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getRequestActor, requireOrgActor, type OrgActor, type RequestActor } from './actor';
import { createActionFactory } from './action-core';
import { getContainer, type Container } from './container';
import { getPlatform } from './platform';

/** What a `defineAction` handler receives besides its validated input. */
export interface ActionContext {
  /** The request's actor (anonymous when signed out). Use `orgActor` for organization data. */
  readonly actor: () => Promise<RequestActor>;
  /** The actor of an organization the user is an active member of; 404s otherwise. */
  readonly orgActor: (orgSlug: string) => Promise<OrgActor>;
  readonly container: () => Promise<Container>;
}

const context: ActionContext = {
  actor: () => getRequestActor(),
  orgActor: (orgSlug) => requireOrgActor(orgSlug),
  container: () => getContainer(),
};

/**
 * Server Actions are public HTTP endpoints: each one validates its input (Zod), resolves the actor
 * itself and lets the use case check permissions (RLS checks them again). See README "A server
 * action" for the pattern.
 */
export const defineAction = createActionFactory<ActionContext>(() => ({
  translator: () => getTranslations('errors'),
  context: () => context,
  report: (error, details) => {
    getPlatform().logger.error('server action failed', { ...details, error });
  },
  rethrowControlFlow: unstable_rethrow,
}));
