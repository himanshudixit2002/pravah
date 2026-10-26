/**
 * Types for the part of `postgres` (postgres.js) that `postgres.ts` uses. The package is loaded by
 * the edge runtime as `npm:postgres@3.4.7` (see `deno.json`); it is not a workspace dependency, so
 * TypeScript gets this declaration instead of the package's own typings.
 */
declare module 'postgres' {
  interface PostgresOptions {
    readonly max?: number;
    readonly prepare?: boolean;
    readonly idle_timeout?: number;
    readonly connect_timeout?: number;
    readonly onnotice?: (notice: unknown) => void;
  }

  interface Sql {
    unsafe(
      query: string,
      parameters?: (string | number | boolean | null)[],
    ): Promise<Readonly<Record<string, unknown>>[]>;
    end(options?: { readonly timeout?: number }): Promise<void>;
  }

  export default function postgres(url: string, options?: PostgresOptions): Sql;
}
