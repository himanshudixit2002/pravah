import 'server-only';
import { type AccountingModule } from '@pravah/accounting';
import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { type ActionContext } from '@/server/action';
import { getAccounting } from '../accounting';

/** Every finance action names the organization in the URL; the member is resolved from it. */
export const OrgSlugSchema = z.string().min(1).max(60);

/** `{ orgSlug, input }`: the action's payload around a module contract. */
export function scoped<TInput extends z.ZodType>(input: TInput) {
  return z.object({ orgSlug: OrgSlugSchema, input });
}

/**
 * Resolves the member of `orgSlug` (404 for anyone else) and runs an accounting use case as them.
 * A successful write refreshes the current route, so Server Components show the new state.
 */
export async function runAccounting<T>(
  orgSlug: string,
  context: ActionContext,
  run: (accounting: AccountingModule, ctx: ActorContext) => AsyncResult<T>,
  options: { readonly refresh?: boolean } = {},
): AsyncResult<T> {
  const [actor, accounting] = await Promise.all([context.orgActor(orgSlug), getAccounting()]);
  const result = await run(accounting, actor.ctx);
  if (result.ok && options.refresh !== false) refresh();
  return result;
}
