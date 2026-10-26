# Packages the mobile app would use if they were installed

No dependency may be added in this build (HANDOFF rule 6). Each entry below has a working
stand-in in the code; installing the package means replacing that stand-in, nothing else.

| Package | Wanted for | Stand-in today |
| --- | --- | --- |
| `@tanstack/react-query-persist-client` + `@tanstack/query-async-storage-persister` | Persisting the query cache to AsyncStorage (offline-tolerant reads), the brief's `src/lib/query.ts` | `src/lib/query-persister.ts`: the same envelope (buster + timestamp + dehydrated state), throttled writes, 24-hour max age, JSON-only queries. Swap for `PersistQueryClientProvider` with `createAsyncStoragePersister({ storage: AsyncStorage })` and keep `shouldPersistQuery` as `dehydrateOptions.shouldDehydrateQuery`. |
| `@sentry/react-native` | Error tracking on mobile (SPEC Observability), `EXPO_PUBLIC_SENTRY_DSN` | `LoggerErrorReporter` in `src/lib/logger.ts`: errors go to the structured logger (console + ring buffer) with the user id. A Sentry adapter implements the same `ErrorReporter` port and is chosen in `src/lib/container.ts` when the DSN is set. |
| `@expo-google-fonts/inter`, `@expo-google-fonts/manrope`, `@expo-google-fonts/jetbrains-mono` (or the TTF files under `assets/fonts`) | The design tokens' font families | System fonts mapped to the token names in `tailwind.config.js` (`TODO(later-bundle-fonts)`). Load the fonts with `expo-font` under the names in `requiredFontNames` and delete the override. |
| `expo-task-manager` | Running code for a push that arrives while the app is closed (headless data messages) | Not needed by any screen yet: taps on background notifications are handled when the app opens (`getLastNotificationResponse` + the response listener in `NotificationsProvider`). |
