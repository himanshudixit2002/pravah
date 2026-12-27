# mobile-customer (item 28): hand-off status

Brief: `docs/briefs/mobile-customer.md`. Owned: `apps/mobile/src/app/(public)/**`, `(customer)/**`, `src/features/customer/**`, `customer.*`/`public.*` locale keys, `.maestro/customer-*.yaml`.

## Done (`apps/mobile/src/features/customer/` + routes)
- Data layer `data/`: typed ports per module (marketplace, rewards, purchases, checkout, engagement, reviews, linking); `createContainerSources` returns `null` for each (not in `AppContainer`), so screens show "coming in this build", never fake data. identity-access + notifications screens call the container directly (wired).
- QR encoder (`qr/`, verified against node-qrcode, 12 tests); scan parsing (`scan/`, 8 tests); wallet, voucher detail + full-screen QR; claims (scan tab, manual code/bill entry, result sheet, list, detail, realtime); draws, winnings + prize claim, loyalty, instant-win plays; profile hub, notifications inbox + preferences, sessions, privacy (export/delete), edit profile, linked businesses (OTP); reviews (mine, write with photos); following + feed + announcement; purchases timeline, order tracking (cancel sheet, return), invoice detail (PDF via web route + share, claim), cart (persisted store, formSheet), checkout (+ mock payment sheet).
- `(customer)/_layout.tsx`: cart formSheet, QR fullScreenModal, cart cleared on sign-out.
- Locale drafts merged (en-IN/hi-IN parity checked): only `customer` and `public` namespaces touched.

## Check state (my paths)
typecheck clean, eslint clean, jest 20 tests pass. Whole-package typecheck currently fails only in the business agent's in-progress files (`src/features/business/**`, missing `business.today.*` keys and `/manage/*` routes).

## Left
1. Public screens: home (shared with customer Home tab, location prompt), search, storefront, product (+add to cart), campaign, draw (countdown/live reveal/confetti), draw verify.
2. RNTL tests: wallet filtering, claim result sheet, order status timeline; pure tests (timeline merge, order steps, bill-claim, cart, checkout model, prize claim, preferences, review draft).
3. Maestro `customer-*.yaml`; `apps/mobile/SHELL_REQUESTS.md`; locale keys for new screens.
4. Typed routes: regenerate with `node <scratch>/gen-routes.cjs` equivalent (`@expo/router-server/build/typed-routes` `regenerateDeclarations('.expo/types')` with `EXPO_ROUTER_APP_ROOT=src/app`) or run `export:check`.
5. Full `typecheck lint test export:check`, `pnpm prettier --write` on owned paths, delete this note.
