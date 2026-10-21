import { describe, expect, it } from 'vitest';
import { CommonErrors, DomainError, defineError, isDomainError } from './domain-error';
import {
  Result,
  all,
  andThen,
  andThenAsync,
  err,
  fromPromise,
  fromThrowable,
  isErr,
  isOk,
  map,
  mapErr,
  match,
  ok,
  unwrapOr,
  unwrapOrThrow,
} from './result';

describe('Result', () => {
  it('wraps values and errors', () => {
    expect(isOk(ok(1))).toBe(true);
    expect(isErr(err('x'))).toBe(true);
    expect(ok().value).toBeUndefined();
    expect(map(ok(1), (v) => v + 1)).toEqual(ok(2));
    expect(map(err('x') as Result<number, string>, (v) => v + 1)).toEqual(err('x'));
    expect(mapErr(err('x'), (e) => `${e}!`)).toEqual(err('x!'));
    expect(mapErr(ok(1) as Result<number, string>, (e) => `${e}!`)).toEqual(ok(1));
    expect(andThen(ok(1), (v) => ok(v * 2))).toEqual(ok(2));
    expect(andThen(err('x') as Result<number, string>, (v) => ok(v * 2))).toEqual(err('x'));
    expect(unwrapOr(err('x') as Result<number, string>, 5)).toBe(5);
    expect(unwrapOr(ok(1), 5)).toBe(1);
    expect(match(ok(1), { ok: (v) => `ok ${v}`, err: () => 'err' })).toBe('ok 1');
    expect(match(err('x'), { ok: () => 'ok', err: (e) => `err ${e}` })).toBe('err x');
    expect(all([ok(1), ok(2)])).toEqual(ok([1, 2]));
    expect(all([ok(1), err('x'), ok(3)])).toEqual(err('x'));
    expect(Result.ok(1)).toEqual(ok(1));
  });

  it('unwraps or throws', () => {
    expect(unwrapOrThrow(ok(1))).toBe(1);
    expect(() => unwrapOrThrow(err(new Error('boom')))).toThrow('boom');
    expect(() => unwrapOrThrow(err(CommonErrors.NotFound()))).toThrow('NOT_FOUND');
    expect(() => unwrapOrThrow(err({ weird: true }))).toThrow('weird');
  });

  it('converts throwing code and promises', async () => {
    expect(fromThrowable(() => 1)).toEqual(ok(1));
    const failed = fromThrowable(() => {
      throw new Error('bad');
    });
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe('UNEXPECTED');
    const mapped = fromThrowable(
      () => {
        throw new Error('bad');
      },
      () => CommonErrors.Conflict(),
    );
    if (!mapped.ok) expect(mapped.error.code).toBe('CONFLICT');
    expect(await fromPromise(Promise.resolve(2))).toEqual(ok(2));
    const rejected = await fromPromise(Promise.reject(new Error('no')));
    expect(rejected.ok).toBe(false);
    const rejectedMapped = await fromPromise(Promise.reject(new Error('no')), () =>
      CommonErrors.Forbidden(),
    );
    if (!rejectedMapped.ok) expect(rejectedMapped.error.code).toBe('FORBIDDEN');
    expect(await andThenAsync(ok(1), (v) => Promise.resolve(ok(v + 1)))).toEqual(ok(2));
    expect(
      await andThenAsync(err('x') as Result<number, string>, (v) => Promise.resolve(ok(v + 1))),
    ).toEqual(err('x'));
  });
});

describe('DomainError', () => {
  it('carries a stable code and details', () => {
    const InvoiceNotFound = defineError('INVOICE_NOT_FOUND', 'Invoice not found');
    const e = InvoiceNotFound({ id: '1' });
    expect(e.code).toBe('INVOICE_NOT_FOUND');
    expect(InvoiceNotFound.code).toBe('INVOICE_NOT_FOUND');
    expect(e.message).toBe('Invoice not found');
    expect(e.details).toEqual({ id: '1' });
    expect(e.is('INVOICE_NOT_FOUND')).toBe(true);
    expect(e.is('OTHER')).toBe(false);
    expect(e.withDetails({ more: 1 }).details).toEqual({ id: '1', more: 1 });
    expect(InvoiceNotFound(undefined, 'custom').message).toBe('custom');
    expect(e.toString()).toBe('INVOICE_NOT_FOUND: Invoice not found');
    expect(JSON.parse(JSON.stringify(e))).toEqual({
      code: 'INVOICE_NOT_FOUND',
      message: 'Invoice not found',
      details: { id: '1' },
    });
    expect(isDomainError(e)).toBe(true);
    expect(isDomainError({ kind: 'DomainError' })).toBe(true);
    expect(isDomainError(new Error('x'))).toBe(false);
    expect(new DomainError({ code: 'X', message: 'y', cause: 'z' }).cause).toBe('z');
  });
});
