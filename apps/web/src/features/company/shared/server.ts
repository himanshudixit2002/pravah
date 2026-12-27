import 'server-only';
import { hasPermission, ok, type DomainError, type Result } from '@pravah/kernel';
import { notFound } from 'next/navigation';
import { requireOrgActor, type OrgActor } from '@/server/actor';

/**
 * The member of `orgSlug`, or a 404 when they lack `permission`: a page never reveals a section
 * its viewer may not use (the sidebar hides it too, and RLS refuses the rows anyway).
 */
export async function requireOrgPermission(orgSlug: string, permission: string): Promise<OrgActor> {
  const actor = await requireOrgActor(orgSlug);
  if (!hasPermission(actor.ctx, permission)) notFound();
  return actor;
}

type Values<T extends Record<string, Result<unknown, DomainError>>> = {
  readonly [K in keyof T]: T[K] extends Result<infer V, DomainError> ? V : never;
};

/** Several independent reads as one `Result`: the first failure wins, otherwise every value. */
export function combine<T extends Record<string, Result<unknown, DomainError>>>(
  results: T,
): Result<Values<T>, DomainError> {
  const values: Record<string, unknown> = {};
  for (const [key, result] of Object.entries(results)) {
    if (!result.ok) return result;
    values[key] = result.value;
  }
  // reason: every key of `results` was copied with its unwrapped value above.
  return ok(values as Values<T>);
}
