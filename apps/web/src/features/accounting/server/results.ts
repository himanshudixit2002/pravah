import 'server-only';
import { type DomainError, type Result } from '@pravah/kernel';
import { notFound } from 'next/navigation';
import { QueryFailedError } from '@/server/query';

const HIDDEN_CODES = new Set([
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'ACCT_JOURNAL_NOT_FOUND',
  'ACCT_BANK_ACCOUNT_NOT_FOUND',
  'ACCT_FIXED_ASSET_NOT_FOUND',
  'ACCT_FISCAL_YEAR_NOT_FOUND',
  'ACCT_ACCOUNT_NOT_FOUND',
]);

/**
 * The value of a page read, or the right response: "not found" and "not allowed" become a 404 (a
 * page never reveals records its viewer may not see), anything else the route's error boundary.
 * Used where a page runs several queries in parallel and unwraps each one.
 */
export function valueOrFail<T>(result: Result<T, DomainError>): T {
  if (result.ok) return result.value;
  if (HIDDEN_CODES.has(result.error.code)) notFound();
  throw new QueryFailedError(result.error.code);
}

/** The value of an optional read (a side panel), or null when it failed for any reason. */
export function valueOrNull<T>(result: Result<T, DomainError>): T | null {
  return result.ok ? result.value : null;
}
