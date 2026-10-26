# @pravah/mobile

One Expo app with two modes: **customer** (discover, wallet, scan to claim, purchases, profile)
and **business** (today, billing/POS, scan to redeem, orders, more), shown when the person belongs
to an organization. Expo SDK 58, Expo Router (typed routes), React 19.3, React Native 0.88,
NativeWind 4 (Tailwind 3.4), Reanimated 4, TanStack Query, i18next. Android first; iOS builds.

This file is the contract for every screen added later (items 16, 28 and 29): copy the patterns.

## Run it

The app uses native modules that Expo Go does not ship (camera, SecureStore, notifications,
Skia), so it runs in a **development build**.

```bash
pnpm install                                  # repository root
pnpm db:start                                 # local Supabase; prints the anon key
cp apps/mobile/.env.example apps/mobile/.env.local   # fill EXPO_PUBLIC_SUPABASE_ANON_KEY
# one-time: build and install the dev client on an emulator or a phone
pnpm --filter @pravah/mobile exec expo run:android      # local Android SDK, or:
pnpm --filter @pravah/mobile build:android:dev          # EAS cloud build (profile "development")
pnpm --filter @pravah/mobile start                       # Metro for the dev client
```

On an Android emulator the host's Supabase is `http://10.0.2.2:54321`; set that as
`EXPO_PUBLIC_SUPABASE_URL` in `.env.local` when running on an emulator. Phone OTP sign-in needs
the SMS test OTPs of `supabase/config.toml` (HANDOFF section 9).

| Command (`pnpm --filter @pravah/mobile ...`) | What it does |
| --- | --- |
| `typecheck` | `tsc --noEmit` (strict, plus typed routes once `expo start` has generated them) |
| `lint` | eslint-config-expo + repository rules, zero warnings |
| `test` | Jest (jest-expo) + React Native Testing Library |
| `export:check` | `expo export --platform android`: the bundling proof used by `scripts/status.sh mobile` |
| `doctor` | `expo-doctor` |
| `build:android:dev`, `build:android:preview` | EAS builds (see `eas.json`, `docs/runbooks/mobile-release.md`) |
| `update` | EAS Update (OTA) for the current branch |

## File map

```
app.config.ts        name, scheme `pravah`, ids `in.pravah.app`, plugins, runtimeVersion, EAS project
eas.json             development / preview / production profiles (Android and iOS)
babel.config.js      babel-preset-expo (+ NativeWind JSX), React Compiler on src/ only
metro.config.js      NativeWind, workspace packages, pnpm-hidden dependencies
tailwind.config.js   design-token preset, ui-native sources scanned, system fonts
config/hidden-dependencies.js   packages Babel presets inject into app code (pnpm, see below)
jest.config.js, jest.setup.ts, jest/   Jest preset, pnpm-safe Reanimated resolver, mocks
.maestro/smoke.yaml  device smoke flow (no backend needed)
scripts/generate-brand-assets.mjs     writes assets/images/*.png (icon, adaptive icon, splash, ...)
src/env.ts           Zod over EXPO_PUBLIC_*; launch fails with every problem listed
src/app/             routes (see Navigation)
src/components/      Screen, Header, Skeletons, PlaceholderScreen, OfflineBanner, ModeSwitcher,
                     OrgSwitcher, NotificationPermissionPrompt, ScannerView, CodeScanPanel,
                     ErrorBoundary, SettingsPanel, auth/{SignInForm,CodeForm}
src/providers/       Container, Auth, Mode, DeepLink, Notifications, AppProviders (launch)
src/lib/             container + modules/*, supabase, query (+ persister, keys), notifications,
                     deeplinks, i18n, errors, realtime, haptics, analytics, logger, session, mode
src/locales/         en-IN.json, hi-IN.json
src/hooks/           useErrorMessage, useLanguage, useOnlineStatus, useBack
src/test-utils/      renderWithProviders
```

## Wiring status

`src/lib/container.ts` is the composition root; each module has a file in `src/lib/modules/`
that turns adapters into the use cases the app may call. Data adapters are the modules' Supabase
adapters on the signed-in user's RLS session; external services use mock adapters until keys
exist. The device never holds a service-role key.

| Module | Status | Notes |
| --- | --- | --- |
| identity-access | wired | Client-callable use cases only (OTP, TOTP, sessions, profile, preferences, export request, deletion request). Export processing and deletion finalisation are worker jobs. Session in SecureStore (chunked). |
| organizations | wired | Whole module (`createSupabaseOrganizations`); events are appended by its SQL functions. Feeds the mode switch, the organization switcher, `buildActorContext` and invite acceptance. |
| billing-plans | wired | Whole module (`createSupabaseBillingPlans`); its `EntitlementService` gates organizations and catalog. Handlers are never registered on the device. |
| notifications | wired | Push token register/unregister, inbox, unread count, mark read, preferences. Fan-out and delivery run in the worker. |
| catalog | wired | Business scan looks up barcodes/SKUs (`lookupByBarcode`, needs `product.view`). |
| customers | not wired (ready) | Committed, but `createSupabaseCustomers` needs a service-role client for the link-by-QR and start-link flows. On mobile wire only the user-scoped repositories and call those two flows through the web API or an Edge Function; never ship a service key. |
| sales | pending | Being built; item 16 wires it with this pattern. |
| inventory | pending | Being built. |
| orders-fulfillment | pending | Being built. |
| payments | pending | Being built (Razorpay checkout key in `EXPO_PUBLIC_RAZORPAY_KEY_ID`, mock without it). |
| rewards | pending | Being built. |
| engagement | pending | Being built. |
| marketplace | pending | Being built. |
| reporting | pending | Being built. |

To wire a module: add `src/lib/modules/<module>.ts` (a `wire...` function over adapters, plus the
Supabase adapters factory when the module has no client-safe factory), add it to `AppContainer`
and `createAppContainer`, update this table, run `bash scripts/status.sh mobile`.

## Patterns

### Screens

- Build every screen on `Screen` (`src/components/Screen.tsx`): safe areas, the large-title
  `Header`, and the `state` prop for `loading` (skeleton), `empty` and `error` (translated message
  and code, retry). A screen never renders a bare spinner or an untranslated error.
- Tab roots use the default `edges={['top']}`; stack screens opened from links pass
  `edges={['top', 'bottom']}` and `onBack={useBack()}` (pops, or goes home when opened cold).
- Components come from `@pravah/ui-native` (Text, Button, Card, ListItem, EmptyState, ...). Use
  its `tw` class pairs and theme tokens, never raw colours; both themes come for free.
- `PlaceholderScreen` marks a route whose feature arrives later; replacing it is the feature
  item's job. Keep the `testID`s (Maestro flows use them).
- Every user-facing string is a catalog key (see i18n), every control has an accessible label,
  alerts are `accessible` with `accessibilityRole="alert"`.
- Route files export an `ErrorBoundary` through their group layout (`ScreenErrorBoundary`); the
  root layout's `RootErrorBoundary` works without providers.

### Data

- Screens call use cases from the container (`useContainer()`), never adapters or supabase-js.
- Every call takes an `ActorContext`: `useMode().actorContext()` (the active organization's
  membership in business mode, the person in customer mode) or `useAuth().personalContext()`.
  Each call gets a fresh correlation id.
- Reads go through TanStack Query with keys from `src/lib/query-keys.ts` (module first, user and
  organization in the key) and `unwrapAsync` to turn a failed `Result` into a thrown
  `DomainFailure`:

  ```tsx
  const { actorContext } = useMode();
  const query = useQuery({
    queryKey: queryKeys.organizations.mine(userId),
    queryFn: () => unwrapAsync(container.organizations.queries.listMyOrganizations.execute(actorContext())),
  });
  <Screen state={query.isPending ? { status: 'loading' } : query.isError ? { status: 'error', error: query.error, onRetry: () => void query.refetch() } : { status: 'ready' }} />
  ```

- Offline: queries are `offlineFirst` and the cache is persisted to AsyncStorage for 24 hours
  (`src/lib/query-persister.ts`). Query functions must return contract DTOs (JSON); mark
  anything sensitive or non-JSON with `meta: { persist: false }`. Mutations run only online.
- Live data: `useRealtimeInvalidation({ table: 'orders', filter: 'customer_id=eq.<id>' },
  queryKey)` refetches when rows change (RLS decides which rows arrive);
  `useRealtimeSubscription` gives the raw change.
- Errors: `useErrorMessage()(error)` returns `{ message, code }` from the code -> key map in
  `src/lib/errors.ts`; add a key to both catalogs when a new code needs its own wording.

### Navigation

- Route groups: `(public)` (anyone: home, `business/[slug]`, `business/[slug]/product/[productSlug]`,
  `draw/[id]`, `draw/[id]/verify`, `search`), `(auth)` (`sign-in`, `verify`, `two-factor`),
  `(customer)/(tabs)` (home, wallet, scan, purchases, profile), `(business)/(tabs)` (today,
  billing, scan, orders, more), `(sheets)` (`org-switcher`, `invite/[token]`, form sheets).
- Guards live in `src/app/_layout.tsx` with `Stack.Protected`: signed-out people get public and
  auth routes; signed-in people get customer or business tabs by mode. `(public)/index` sends
  signed-in people to their home tab. Add a detail screen inside its group (for example
  `(customer)/orders/[id].tsx`) and it inherits the guard.
- Typed routes are on. Navigate with route patterns: `router.push({ pathname: '/business/[slug]',
  params: { slug } })`.
- Deep links: `src/lib/deeplinks.ts` parses notification paths, `pravah://` links and universal
  links on `EXPO_PUBLIC_APP_URL` into a `DeepLinkTarget`; `routeForTarget` maps targets to routes
  (today the hosting tab, with ids as params). When a detail screen lands, change only its row in
  `routeForTarget` and the parser test. `+native-intent.tsx` rewrites links that open the app;
  in-app links, scans and notification taps call `useDeepLinks().open(target, source)`, which
  switches mode or organization first when the target needs it.

### Mode and organizations

`ModeProvider` keeps the person's choice (customer or business plus organization) in AsyncStorage,
lists memberships with `listMyOrganizations` and resolves the active membership with
`resolveMembership`. `ModeSwitcher` (Profile, More) and `OrgSwitcher` (More, the org-switcher
sheet) change it; the root navigator swaps the tab set.

### Notifications

- `NotificationsProvider` sets the foreground handler and the Android channels `default` and
  `urgent` (the server picks one per message), registers the Expo push token through
  `RegisterPushToken` while signed in, re-registers when the OS rotates it, and unregisters
  before sign-out (a sign-out task, while the session can still prove ownership).
- Ask for permission at a meaningful moment: render `<PushPermissionCard />` where rewards or
  orders appear (customer Home, business Today). It explains first, and "Not now" keeps the
  system dialog unused for a week.
- A tap (warm or cold start) reads `data.deepLink` and `data.notificationId`, marks the inbox row
  read and opens the target. A notification received in the foreground refreshes
  `queryKeys.notifications.all`.
- Push needs `EXPO_PUBLIC_EAS_PROJECT_ID`; without it registration is skipped with a warning.

### i18n

- Strings live in `src/locales/en-IN.json` and `hi-IN.json`; `t('auth.signIn.title')` is
  type-checked against the English catalog (`src/types/i18next.d.ts`), and
  `src/lib/i18n.test.ts` fails when the Hindi catalog misses a key or an `{{interpolation}}`.
- Namespaces: the shell owns `app`, `common`, `errors`, `auth`, `mode`, `organizations`,
  `pushPrompt`, `scanner`, `tabs`, `settings`, `invite`, `notifications`, `notFound`,
  `errorBoundary`, `languages`, `offline`, and the temporary `placeholders`. The customer item
  adds `customer.*`/`public.*`, the business item `business.*`.
- The language follows the device (expo-localization) until chosen in settings (`useLanguage`).
- Money through `Money.format()` / `<Money />`, dates with `Intl` in the organization's zone.

### Haptics, analytics, logging

- `container.haptics.play('scanAccepted')`: outcomes the app decides; design-system controls
  already tap on press.
- `container.analytics.track('mode_switched', { mode })`: typed events (`src/lib/analytics.ts`),
  mock adapter now.
- `container.logger` (kernel `Logger`): warnings and errors reach the console, everything goes to
  a ring buffer that `errorReporter.capture` attaches to reports.

### Testing

- Jest + React Native Testing Library v14: `render`, `userEvent` and `fireEvent` are async (always
  `await`), query by role or label, use `renderWithProviders` (real catalogs, safe-area metrics).
  Pure logic gets plain unit tests next to the file (`*.test.ts`).
- Mocks in `jest.setup.ts`: AsyncStorage, NetInfo and Worklets (official mocks), Gesture Handler
  setup, Reanimated `setUpTests`; Skia is a no-op stand-in (`jest/mocks`).
- Maestro flows live in `.maestro/` (`maestro test apps/mobile/.maestro/smoke.yaml` against a dev
  build). The customer and business items add `customer-*.yaml` / `business-*.yaml`.

### EAS builds and OTA updates

- Profiles: `development` (dev client, internal APK), `preview` (internal APK), `production`
  (Play app bundle, auto-incremented version code); iOS has matching profiles. Each uses the EAS
  environment of the same name for its `EXPO_PUBLIC_*` values.
- OTA: `runtimeVersion: { policy: 'appVersion' }`, so an update reaches only binaries of the same
  `version`; bump `version` in `app.config.ts` whenever native code or config plugins change.
  Channels match the profile names. Steps, rollback and checks: `docs/runbooks/mobile-release.md`.

## pnpm specifics (why some config looks unusual)

- `babel.config.js` resolves `babel-preset-expo` from `expo`, and wraps NativeWind's preset so
  the plugins it names resolve from NativeWind's own install.
- `config/hidden-dependencies.js` maps `react-native-css-interop` and `@babel/runtime`, which
  those presets import into app code, for Metro (`extraNodeModules`) and Jest.
- `jest/resolver.js` is Reanimated's Jest resolver with its Worklets check fixed for pnpm store
  paths (which contain the text `react-native-worklets`).

## Known limitations

- `expo-doctor`: 19 of 20 checks pass. The SDK version check lists 17 patch updates
  (expo 58.0.16 -> 58.0.19, expo-router, expo-notifications, jest-expo, ...) that need a
  dependency change, which this build may not make; TypeScript is excluded on purpose
  (`expo.install.exclude`, ADR-0002 pins 5.9.3).
- Fonts: system fonts stand in for Inter, Manrope and JetBrains Mono (`TODO(later-bundle-fonts)`).
  Code that sets `fontFamily` from `fonts` directly (Skia labels) falls back to the platform font.
- Brand images are generated geometry (`scripts/generate-brand-assets.mjs`); replace with designer
  artwork under the same file names.
- Packages not installed and their stand-ins: `NEEDS.md`.
- Shared element transitions stay off until a feature needs them: set
  `"reanimated": { "staticFeatureFlags": { "ENABLE_SHARED_ELEMENT_TRANSITIONS": true } }` in
  `package.json` and rebuild the dev client.
- No device or emulator was available while building the shell: the build proof is
  `export:check`, and runtime behaviour on a device still needs a pass with the dev build.
