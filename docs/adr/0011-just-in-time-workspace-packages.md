# ADR-0011: Workspace packages are consumed from TypeScript source

Status: Accepted · Date: 2026-10-21

## Decision

Every internal package exports `src/index.ts` directly. Next.js (`transpilePackages`), Vitest, tsx, Metro and the Supabase Edge bundler all compile TypeScript, so there is no `dist`, no build ordering for libraries and no stale output. Only `design-tokens` (CSS generation) and the apps have a `build` task.

## Consequences

- Type checking runs per package with `tsc --noEmit` against the strict shared tsconfig.
- Publishing a package to npm would need a build step; none is planned.
