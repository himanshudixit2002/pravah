/** Values the worker binds as query parameters; every statement casts them explicitly (`$1::uuid`). */
export type SqlParameter = string | number | boolean | null;

/** A row as the driver returns it; adapters validate it with Zod before use. */
export type SqlRow = Readonly<Record<string, unknown>>;

/**
 * The slice of a Postgres driver the worker needs: parameterised statements and a way to close the
 * connection. `postgres.js` backs it in the edge runtime (`postgres.ts`), a scripted fake in tests.
 * Direct SQL is required because pgmq and the `app` helpers are not exposed through PostgREST.
 */
export interface SqlClient {
  query(text: string, parameters?: readonly SqlParameter[]): Promise<readonly SqlRow[]>;
  end(): Promise<void>;
}
