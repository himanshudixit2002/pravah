# ADR-0085: Tax contract suites ship through a test-only entry point

Status: Accepted · Date: 2026-10-26

## Context

The tax brief makes `taxCalculatorContract` part of the public API: every tax regime, including one registered from another package, must pass it, and CONVENTIONS section 8 says contract suites are exported so adapters elsewhere can run them. The suites import Vitest and fast-check, which are dev dependencies. Re-exporting them from `src/index.ts` loads both whenever any runtime code imports `@pravah/tax`, which the wave-1 lessons forbid ("not re-exported from `src/index.ts`"). Sales and purchasing are about to import the runtime entry for `TaxCalculator`, amount in words and the GST ledger.

## Decision

- `src/index.ts` exports no contract suite.
- `packages/modules/tax/package.json` adds a second export, `@pravah/tax/testing`, that points at `src/infrastructure/__contracts__/index.ts`: `taxCalculatorContract`, `gstLedgerRepositoryContract`, `hsnRepositoryContract` and `rateScheduleRepositoryContract`, run with `describeContract` from `@pravah/testing`.
- Only test files import `@pravah/tax/testing`. `src/index.test.ts` checks that the runtime entry exports no suite and that the manifest maps `./testing` to the suites.

## Alternatives

- Re-export from `src/index.ts`, as some wave-1 modules still do: every runtime import would load Vitest, so it was rejected.
- Keep the suites internal, as catalog does: a regime or adapter in another package could no longer prove it meets the port, which drops part of the brief's public API.

## Consequences

- CONVENTIONS section 2 ("`src/index.ts` is the only file other packages may import") gains one exception: the `/testing` entry, for test code only. The ESLint rule that forbids `@pravah/*/src/*` imports still holds.
- Other modules can adopt the same pattern when their suites have to leave the package.
