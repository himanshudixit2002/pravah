# ADR-0001: Kick-off decisions (name, brand, categories, build approach)

Status: Accepted · Date: 2026-10-21

## Context

The specification left three inputs blank (platform name, brand personality and target customers, launch categories) and asked for a phase-gated build. The owner asked for the whole product to be built in one pass, with testing included, without phase gates.

## Decision

- **Name: Pravah** (प्रवाह, "flow"): everything flows from one dashboard. The name is a single constant in `@pravah/design-tokens` (`brand.name`) and in the i18n catalogs, so renaming is a one-line change plus package scope.
- **Brand personality**: trusted, modern, warm. **Target customers**: local shops, cafés, salons, retailers and service providers.
- **Launch categories**: retail (grocery, fashion, electronics, pharmacy), food and beverage (café, restaurant, bakery, sweets), services (salon and spa, repairs, fitness, education). The taxonomy is seed data editable by the platform admin.
- **Build approach**: all phases are implemented in one pass. The phase roadmap in the spec is kept as the *dependency order* of the work and as the structure of the HLD, not as approval gates. Items the spec marks "designed now, built later" remain ports and `TODO(later-*)` entries tracked in `docs/TODO.md`.

## Alternatives

- Ask for the blanks: rejected by the owner's instruction to proceed without pauses.
- Keep phase gates: rejected by the owner.

## Consequences

- Any of the three inputs can be changed later without structural work.
- Verification that depends on hardware (an Android device build) is documented as a manual step in the runbooks rather than claimed as done.
