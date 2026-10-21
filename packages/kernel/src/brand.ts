declare const __brand: unique symbol;

/** Nominal typing helper: `Brand<string, 'InvoiceId'>` is not assignable from a plain string. */
export type Brand<T, B extends string> = T & { readonly [__brand]: B };

/** Exhaustiveness guard for switch statements over discriminated unions. */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}
