import { DomainError, CommonErrors } from './domain-error';

export interface Ok<T> {
  readonly ok: true;
  readonly value: T;
}

export interface Err<E> {
  readonly ok: false;
  readonly error: E;
}

/** Expected failures travel as values. `E` defaults to DomainError. */
export type Result<T, E = DomainError> = Ok<T> | Err<E>;

export type AsyncResult<T, E = DomainError> = Promise<Result<T, E>>;

export function ok<T>(value: T): Ok<T>;
export function ok(): Ok<void>;
export function ok<T>(value?: T): Ok<T | undefined> {
  return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}

export function isOk<T, E>(r: Result<T, E>): r is Ok<T> {
  return r.ok;
}

export function isErr<T, E>(r: Result<T, E>): r is Err<E> {
  return !r.ok;
}

export function map<T, U, E>(r: Result<T, E>, fn: (value: T) => U): Result<U, E> {
  return r.ok ? ok(fn(r.value)) : r;
}

export function mapErr<T, E, F>(r: Result<T, E>, fn: (error: E) => F): Result<T, F> {
  return r.ok ? r : err(fn(r.error));
}

export function andThen<T, U, E, F = E>(
  r: Result<T, E>,
  fn: (value: T) => Result<U, F>,
): Result<U, E | F> {
  return r.ok ? fn(r.value) : r;
}

export async function andThenAsync<T, U, E, F = E>(
  r: Result<T, E>,
  fn: (value: T) => Promise<Result<U, F>>,
): Promise<Result<U, E | F>> {
  return r.ok ? fn(r.value) : r;
}

export function unwrapOr<T, E>(r: Result<T, E>, fallback: T): T {
  return r.ok ? r.value : fallback;
}

/** For tests and composition roots only: a failing Result becomes a thrown error. */
export function unwrapOrThrow<T, E>(r: Result<T, E>): T {
  if (r.ok) return r.value;
  const e: unknown = r.error;
  if (e instanceof Error) throw e;
  if (e instanceof DomainError) throw new Error(e.toString());
  throw new Error(`Result was an error: ${JSON.stringify(e)}`);
}

export function match<T, E, A, B>(
  r: Result<T, E>,
  handlers: { ok: (value: T) => A; err: (error: E) => B },
): A | B {
  return r.ok ? handlers.ok(r.value) : handlers.err(r.error);
}

/** Collects an array of Results into a Result of array, failing on the first error. */
export function all<T, E>(results: readonly Result<T, E>[]): Result<T[], E> {
  const values: T[] = [];
  for (const r of results) {
    if (!r.ok) return r;
    values.push(r.value);
  }
  return ok(values);
}

/** Wraps a function that may throw. Thrown values become `CommonErrors.Unexpected` unless mapped. */
export function fromThrowable<T>(
  fn: () => T,
  mapError?: (cause: unknown) => DomainError,
): Result<T> {
  try {
    return ok(fn());
  } catch (cause) {
    return err(mapError ? mapError(cause) : CommonErrors.Unexpected({ cause: String(cause) }));
  }
}

export async function fromPromise<T>(
  promise: Promise<T>,
  mapError?: (cause: unknown) => DomainError,
): AsyncResult<T> {
  try {
    return ok(await promise);
  } catch (cause) {
    return err(mapError ? mapError(cause) : CommonErrors.Unexpected({ cause: String(cause) }));
  }
}

export const Result = {
  ok,
  err,
  isOk,
  isErr,
  map,
  mapErr,
  andThen,
  andThenAsync,
  unwrapOr,
  unwrapOrThrow,
  match,
  all,
  fromThrowable,
  fromPromise,
} as const;
