# Mobile release runbook (Android first)

How the Expo app in `apps/mobile` goes from a commit to testers and to the Play Store, and how a
JavaScript-only fix ships over the air. Configuration lives in `apps/mobile/app.config.ts` and
`apps/mobile/eas.json`; run commands from the repository root unless stated otherwise.

## 1. One-time setup

1. Create the EAS project (Expo account with access to the organization):
   `cd apps/mobile && npx eas-cli@latest init`. Copy the project id.
2. Create EAS environment variables for each environment (`development`, `preview`,
   `production`). Each build profile reads the environment of the same name:

   | Variable | development | preview | production |
   | --- | --- | --- | --- |
   | `EXPO_PUBLIC_SUPABASE_URL` | local or staging project | `pravah-staging` | `pravah-prod` |
   | `EXPO_PUBLIC_SUPABASE_ANON_KEY` | matching anon key | staging anon key | production anon key |
   | `EXPO_PUBLIC_APP_URL` | `http://localhost:3000` | staging web origin (https) | production web origin (https) |
   | `EXPO_PUBLIC_EAS_PROJECT_ID` | project id | project id | project id |
   | `EXPO_PUBLIC_RAZORPAY_KEY_ID` | blank (mock) | test key | live key |
   | `EXPO_PUBLIC_SENTRY_DSN` | blank | optional | set once the SDK is installed (NEEDS.md) |
   | `EXPO_OWNER` | Expo account slug | same | same |

   `npx eas-cli@latest env:create --environment preview --name EXPO_PUBLIC_SUPABASE_URL --value ...`
   Only `EXPO_PUBLIC_*` values reach the app; never add a service-role key or any secret.
3. Android signing: let EAS generate and keep the upload keystore on the first production build
   (`eas credentials` to inspect). Back it up through EAS, never in the repository.
4. Universal links: with an https `EXPO_PUBLIC_APP_URL`, `app.config.ts` adds verified intent
   filters for `/b/*`, `/draws/*`, `/search`, `/claim` and `/invite/*`. The web app must serve
   `/.well-known/assetlinks.json` with the package `in.pravah.app` and the signing certificate's
   SHA-256 (`eas credentials` shows it), and `apple-app-site-association` for iOS.
5. Play Console: create the app `in.pravah.app`, finish the store listing, content rating and data
   safety form (camera for codes, location for nearby shops, notifications), and upload the first
   bundle by hand once; after that `eas submit` can publish to the internal track. Create a Google
   service account key for `eas submit` and store it in EAS.

## 2. Before every build

```bash
bash scripts/status.sh mobile            # typecheck, lint, test, export:check: all pass
pnpm --filter @pravah/mobile exec expo-doctor
```

Record any doctor finding that is not the known SDK patch list (apps/mobile/README.md, Known
limitations). Make sure `version` in `app.config.ts` is right (section 4).

## 3. Builds

| Goal | Command (from `apps/mobile`) | Result |
| --- | --- | --- |
| Developer build with the dev client | `npx eas-cli@latest build --profile development --platform android` | internal APK; then `pnpm start` and open the app |
| Local developer build (Android SDK installed) | `npx expo run:android` | debug build on the attached emulator or phone |
| Tester build | `npx eas-cli@latest build --profile preview --platform android` | internal APK, install link for testers, channel `preview` |
| Store build | `npx eas-cli@latest build --profile production --platform android` | app bundle, version code auto-incremented, channel `production` |
| Submit to Play internal testing | `npx eas-cli@latest submit --profile production --platform android --latest` | draft release on the internal track |

iOS builds use the same profiles with `--platform ios` (the iOS release itself is designed now,
built later).

After a preview or production build: install it, run the smoke flow on a device or emulator
(`maestro test apps/mobile/.maestro/smoke.yaml`), sign in with a test number, open a voucher deep
link and a notification from the staging worker, switch to business mode with a seeded owner.

## 4. Versions and over-the-air updates

- `runtimeVersion` uses the `appVersion` policy: a binary accepts only updates built for the same
  `version`. Bump `version` (and rebuild) whenever native code changes: a new or upgraded native
  module, a config plugin option, permissions, icons or splash, the Expo SDK.
- JavaScript-only changes ship with EAS Update to the channel of the installed builds:

  ```bash
  cd apps/mobile
  npx eas-cli@latest update --channel preview --message "Fix wallet empty state"
  npx eas-cli@latest update --channel production --message "Fix wallet empty state"
  ```

  Ship to `preview`, check on a preview build, then repeat on `production`.
- Roll back a bad update: `npx eas-cli@latest update:republish --group <previous group id>` (or
  `update:rollback` in the EAS dashboard) on the same channel. A binary-level problem needs a new
  build with a higher `version`.

## 5. Release checklist

1. `bash scripts/status.sh mobile` passes; web and database checks are green for the same commit.
2. Database migrations the app depends on are applied to the target Supabase project first.
3. `version` bumped if native code changed; changelog written.
4. Preview build tested (section 3), including both languages and both themes.
5. Production build submitted to the internal track; promote to closed, then production in the
   Play Console after testers confirm.
6. Watch error reports and push delivery receipts (notifications worker) for the first hours.

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| App closes at launch with "Invalid app environment" | An `EXPO_PUBLIC_*` variable is missing or malformed for that EAS environment; fix it and rebuild (values are inlined at build time). |
| No push token, warning "push disabled" | `EXPO_PUBLIC_EAS_PROJECT_ID` not set for the environment, or the emulator lacks Google Play services. |
| Universal links open the browser | `assetlinks.json` missing or the certificate fingerprint differs from the EAS keystore. |
| An OTA update never arrives | The build's `version` differs from the update's runtime version, or the update went to another channel. |
| Metro cannot resolve `react-native-css-interop` or `@babel/runtime` | `apps/mobile/config/hidden-dependencies.js` must map them (pnpm isolated installs). |
