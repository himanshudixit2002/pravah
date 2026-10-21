# ADR-0010: Tailwind v4 on web, Tailwind v3 + NativeWind 4 on mobile, one token source

Status: Accepted · Date: 2026-10-21

## Context

Tailwind 4 is the current major for web. NativeWind's stable line (4.x) depends on Tailwind 3; NativeWind 5 (Tailwind 4) is a release candidate, which the "latest stable" rule excludes.

## Decision

- `@pravah/design-tokens` is the only place tokens are defined. Its build emits `theme.css` (Tailwind 4 `@theme`), `tailwind-preset.cjs` (Tailwind 3 preset for NativeWind) and `native-theme.json`.
- `apps/web` and `packages/ui-web` use Tailwind 4.3. `apps/mobile` and `packages/ui-native` use Tailwind 3.4 through NativeWind 4.2.
- When NativeWind 5 ships as stable, the mobile side switches to the same `theme.css`; nothing else changes.

## Consequences

- Two Tailwind majors exist in the lockfile, isolated per app by pnpm.
