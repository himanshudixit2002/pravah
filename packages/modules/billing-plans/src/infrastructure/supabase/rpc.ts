import { type AsyncResult, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { type BillingDb, type DbResponse } from './client';
import { mapDbError } from './errors';
import { parseRows } from './rows';

/** Runs an RPC and validates its jsonb result. */
export async function callRpc<S extends z.ZodType>(
  db: BillingDb,
  fn: string,
  args: Record<string, unknown>,
  schema: S,
): AsyncResult<z.output<S>> {
  const response = await db.rpc(fn, args);
  return fromResponse(response, schema, fn);
}

export function fromResponse<S extends z.ZodType>(
  response: DbResponse,
  schema: S,
  what: string,
): Result<z.output<S>> {
  if (response.error) return { ok: false, error: mapDbError(response.error) };
  return parseRows(schema, response.data, what);
}
