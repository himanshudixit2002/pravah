import { CommonErrors, defineError, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { OrderErrors } from '../../domain/errors';

/** The part of a PostgREST / RPC error the adapters look at. */
export interface PostgrestErrorLike {
  readonly message: string;
  readonly code?: string | undefined;
  readonly details?: string | null | undefined;
  readonly hint?: string | null | undefined;
}

export interface PostgrestResponse {
  readonly data: unknown;
  readonly error: PostgrestErrorLike | null;
}

/**
 * The slice of supabase-js these adapters use: every read and write is a SQL function, so `rpc` is
 * all there is. Structural on purpose (the identity-access pattern): no query-builder generic is
 * instantiated (TS2589) and tests drive the adapters with a scripted client.
 */
export interface OrdersClientLike {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<PostgrestResponse>;
}

/**
 * What the factory accepts: a real `SupabaseClient` or an `OrdersClientLike`. The parameter types
 * are `never` on purpose, so a real client is assignable without TypeScript comparing its generics.
 */
export interface OrdersClient {
  rpc(fn: never, args?: never): unknown;
}

/** Narrows by assertion; `adapters.test.ts` proves a real client exposes this call. */
export function asClientLike(client: OrdersClient): OrdersClientLike {
  return client as OrdersClientLike;
}

export const RowShapeInvalid = defineError(
  'ROW_SHAPE_INVALID',
  'A database row did not match its schema',
);

const NotFoundLike = new Set(['CUSTOMER_NOT_FOUND']);

const KNOWN_ERRORS = new Map<string, (details?: Readonly<Record<string, unknown>>) => DomainError>(
  [...Object.values(CommonErrors), ...Object.values(OrderErrors)].map((f) => [f.code, f]),
);

/** SQL functions `raise exception 'CODE: message'`; the code maps back to the domain error. */
const LEADING_CODE = /^([A-Z][A-Z0-9_]+)(?::\s*(.*))?$/s;

export function mapSupabaseError(error: PostgrestErrorLike): DomainError {
  const match = LEADING_CODE.exec(error.message.trim());
  if (match) {
    const [, code, rest] = match;
    const factory = code === undefined ? undefined : KNOWN_ERRORS.get(code);
    if (factory) return factory({ detail: rest ?? null });
    if (code !== undefined && NotFoundLike.has(code))
      return CommonErrors.NotFound({ detail: rest ?? null, code });
  }
  if (error.code === '42501') return CommonErrors.Forbidden({ message: error.message });
  if (error.code === '28000') return CommonErrors.Unauthenticated();
  if (error.code === '23505') return CommonErrors.Conflict({ message: error.message });
  if (
    error.code === '23514' ||
    error.code === '23502' ||
    error.code === '23503' ||
    error.code === '22P02'
  ) {
    return CommonErrors.ValidationFailed({ message: error.message, code: error.code });
  }
  return CommonErrors.Unexpected({ message: error.message, code: error.code ?? null });
}

export function parseRow<S extends z.ZodType>(
  schema: S,
  data: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(
        RowShapeInvalid({
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
      );
}

/** Calls a SQL function and validates its (jsonb) result. */
export async function call<S extends z.ZodType>(
  client: OrdersClientLike,
  fn: string,
  args: Record<string, unknown>,
  schema: S,
): Promise<Result<z.output<S>, DomainError>> {
  const response = await client.rpc(fn, args);
  if (response.error) return err(mapSupabaseError(response.error));
  return parseRow(schema, response.data ?? null);
}

/** The SQL functions behind the adapters (`supabase/migrations/20261021030100_orders-fulfillment.sql`). */
export const FUNCTIONS = {
  place: 'orders_place',
  transition: 'orders_transition',
  captureProof: 'orders_capture_proof',
  issueOtp: 'orders_issue_delivery_otp',
  addNote: 'orders_add_note',
  recordPayment: 'orders_record_payment',
  recordRefund: 'orders_record_refund',
  linkInvoice: 'orders_link_invoice',
  mergeCustomers: 'orders_merge_customers',
  slotUsage: 'orders_slot_usage',
  listStaleUnpaid: 'orders_list_stale_unpaid',
  requestReturn: 'orders_request_return',
  decideReturn: 'orders_decide_return',
  completeReturn: 'orders_complete_return',
  getSettings: 'orders_get_settings',
  saveSettings: 'orders_save_settings',
  storefront: 'orders_storefront',
  storefrontItems: 'orders_storefront_items',
  invoiceOrder: 'orders_invoice_order',
  get: 'orders_get',
  list: 'orders_list',
  listMine: 'orders_list_mine',
  history: 'orders_history',
  getReturn: 'orders_get_return',
  listReturns: 'orders_list_returns',
  availability: 'inventory_public_availability',
} as const;
