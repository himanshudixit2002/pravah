# ADR-0003: Modular monolith with Clean Architecture per bounded context

Status: Accepted · Date: 2026-10-21

## Context

Twenty-one bounded contexts, two apps (Next.js, Expo) and Supabase Edge Functions must share domain logic without creating a distributed system on day one.

## Decision

- Each context is a workspace package `@pravah/<context>` with `domain`, `application`, `infrastructure`, `contracts` folders and a single public entry `src/index.ts`.
- Dependency rule `infrastructure -> application -> domain` is enforced by `eslint-plugin-boundaries`; cross-package deep imports are banned by `no-restricted-imports`; the domain layer may import only `@pravah/kernel` and `@pravah/events`.
- Modules integrate through public APIs (read-mostly) and domain events (write-side reactions). Composition roots (one per app, one per Edge Function) wire adapters.
- Packages are consumed from source (no build step), so the same code runs in Node (Next.js), Deno (Edge Functions) and Hermes (React Native). Domain and application tsconfigs have `types: []` and `lib: ES2023`, so Node-only or DOM-only APIs fail to compile.

## Alternatives

- Microservices: operational cost far above the team size; rejected.
- A single `src/` with folders per feature: boundary rules become conventions instead of lint errors; rejected.

## Consequences

- Extracting a module into its own service later means moving a package and replacing the in-process event bus with the queue transport that already exists.
- Agents and contributors can work on modules in parallel with little merge contention.
