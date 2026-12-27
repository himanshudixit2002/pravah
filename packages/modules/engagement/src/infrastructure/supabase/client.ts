import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import { mapSupabaseError, rowShapeInvalid } from './errors';

/** What a query or RPC resolves to. `data` is untyped on purpose: rows are validated with Zod. */
export interface SupabaseResponse {
  readonly data: unknown;
  readonly error: {
    readonly message: string;
    readonly code?: string;
    readonly details?: string;
  } | null;
}

export interface SupabaseFilter extends PromiseLike<SupabaseResponse> {
  select(columns?: string): SupabaseFilter;
  eq(column: string, value: unknown): SupabaseFilter;
  in(column: string, values: readonly unknown[]): SupabaseFilter;
  is(column: string, value: null | boolean): SupabaseFilter;
  lt(column: string, value: unknown): SupabaseFilter;
  gte(column: string, value: unknown): SupabaseFilter;
  or(filters: string): SupabaseFilter;
  order(column: string, options?: { ascending?: boolean }): SupabaseFilter;
  limit(count: number): SupabaseFilter;
  maybeSingle(): PromiseLike<SupabaseResponse>;
}

export interface SupabaseTable {
  select(columns?: string): SupabaseFilter;
  insert(rows: unknown): SupabaseFilter;
  update(values: Record<string, unknown>): SupabaseFilter;
}

/**
 * The slice of supabase-js the adapters use. Narrowing the surface keeps the adapters typed without the
 * generated database types (TS2589 otherwise) and lets tests drive them with a recording fake.
 */
export interface SupabaseLike {
  from(table: string): SupabaseTable;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<SupabaseResponse>;
}

/**
 * What `asSupabaseLike` accepts: a real `SupabaseClient`. The parameter types are `never` on purpose: a
 * real client is assignable without TypeScript instantiating its query-builder generics.
 */
export interface SupabaseClientInput {
  from(relation: never): unknown;
  rpc(fn: never, args?: never): unknown;
}

/** The one bridge from the real client to `SupabaseLike`; `adapters.test.ts` proves the chain exists. */
export function asSupabaseLike(client: SupabaseClientInput): SupabaseLike {
  return client as SupabaseLike;
}

export const ENGAGEMENT_TABLES = {
  prizes: 'prizes',
  draws: 'draws',
  tiers: 'draw_tiers',
  entries: 'draw_entries',
  results: 'draw_results',
  proofs: 'draw_proofs',
  winners: 'winners',
  configs: 'instant_win_configs',
  plays: 'instant_win_plays',
  programs: 'loyalty_programs',
  accounts: 'loyalty_accounts',
  ledger: 'points_ledger',
  lots: 'points_lots',
  multipliers: 'loyalty_multipliers',
  codes: 'referral_codes',
  referrals: 'referrals',
  wall: 'public_winners',
} as const;

export const ENGAGEMENT_FUNCTIONS = {
  saveDraw: 'engagement_save_draw',
  scheduleDraw: 'engagement_schedule_draw',
  commitCandidates: 'engagement_commit_candidates',
  commitDraw: 'engagement_commit_draw',
  startDraw: 'engagement_start_draw',
  drawSecret: 'engagement_draw_secret',
  runDraw: 'engagement_run_draw',
  cancelDraw: 'engagement_cancel_draw',
  addGrantEntry: 'engagement_add_grant_entry',
  addFreeEntry: 'engagement_add_free_entry',
  markInvoiceVoided: 'engagement_mark_invoice_voided',
  adjustPrizeStock: 'engagement_adjust_prize_stock',
  verifyWinner: 'engagement_verify_winner',
  claimPrize: 'engagement_claim_prize',
  startFulfilment: 'engagement_start_fulfilment',
  markDelivered: 'engagement_mark_delivered',
  forfeitWinner: 'engagement_forfeit_winner',
  setWinnerPublicity: 'engagement_set_winner_publicity',
  configureInstantWin: 'engagement_configure_instant_win',
  grantPlay: 'engagement_grant_play',
  playInstantWin: 'engagement_play_instant_win',
  configureLoyalty: 'engagement_configure_loyalty',
  earnPoints: 'engagement_earn_points',
  redeemPoints: 'engagement_redeem_points',
  reverseInvoicePoints: 'engagement_reverse_invoice_points',
  reverseRewardPoints: 'engagement_reverse_reward_points',
  expirePoints: 'engagement_expire_points',
  upgradeTier: 'engagement_upgrade_tier',
  evaluateTier: 'engagement_evaluate_tier',
  addMultiplier: 'engagement_add_multiplier',
  createReferralCode: 'engagement_create_referral_code',
  applyReferral: 'engagement_apply_referral',
  qualifyReferral: 'engagement_qualify_referral',
  rejectReferral: 'engagement_reject_referral',
  markReferralRewarded: 'engagement_mark_referral_rewarded',
  foldCustomers: 'engagement_fold_customers',
  drawPublic: 'engagement_draw_public',
  myEntries: 'engagement_my_entries',
  myPlays: 'engagement_my_plays',
  myWinnings: 'engagement_my_winnings',
  myLoyalty: 'engagement_my_loyalty',
} as const;

/** Validates `data` with a schema; a mismatch is a programming error surfaced as a Result. */
export function parse<S extends z.ZodType>(
  schema: S,
  data: unknown,
): Result<z.output<S>, DomainError> {
  const parsed = schema.safeParse(data);
  return parsed.success
    ? ok(parsed.data)
    : err(rowShapeInvalid(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)));
}

/** Runs a query or RPC and validates its data (or returns `null` for none). */
export async function fetchOne<S extends z.ZodType>(
  query: PromiseLike<SupabaseResponse>,
  schema: S,
): Promise<Result<z.output<S> | null, DomainError>> {
  const { data, error } = await query;
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok(null);
  return parse(schema, data);
}

/** Runs a query or RPC that returns a list (an array of rows or a jsonb array). */
export async function fetchMany<S extends z.ZodType>(
  query: PromiseLike<SupabaseResponse>,
  schema: S,
): Promise<Result<z.output<S>[], DomainError>> {
  const { data, error } = await query;
  if (error) return err(mapSupabaseError(error));
  if (data === null || data === undefined) return ok([]);
  if (!Array.isArray(data)) return err(rowShapeInvalid(['expected an array']));
  const rows: z.output<S>[] = [];
  for (const row of data as unknown[]) {
    const parsed = parse(schema, row);
    if (!parsed.ok) return parsed;
    rows.push(parsed.value);
  }
  return ok(rows);
}

/** Runs a query whose result is only success or failure. */
export async function execute(
  query: PromiseLike<SupabaseResponse>,
): Promise<Result<unknown, DomainError>> {
  const { data, error } = await query;
  return error ? err(mapSupabaseError(error)) : ok(data);
}
