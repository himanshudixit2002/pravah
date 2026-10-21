# ADR-0002: TypeScript 5.9 until the ecosystem supports TypeScript 7

Status: Accepted · Date: 2026-10-21

## Context

The npm `latest` tag for `typescript` is 7.0 (the native compiler). `typescript-eslint` 8.72 declares `typescript >=4.8.4 <6.1.0`, `eslint-config-next` and `next build` type checking are validated against 5.x, and the Expo template pins `~6.0`.

## Decision

Pin `typescript` to `5.9.3` through the pnpm catalog. Revisit when `typescript-eslint` and Next.js declare support for 7.x. The compiler options already use only flags that exist in 6.0/7.0 (`moduleResolution: bundler`, `verbatimModuleSyntax`, no `baseUrl`), so the upgrade is a version bump.

## Alternatives

- TypeScript 7: typed linting would break; rejected.
- TypeScript 6.0: supported by typescript-eslint but not yet by `next build`'s type plugin; rejected until Next declares support.

## Consequences

- One catalog entry controls the version for every package.
- `pnpm outdated` will keep reporting 7.x; this ADR is the reason.
