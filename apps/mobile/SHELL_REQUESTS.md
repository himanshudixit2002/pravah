# Requests to the mobile shell

Feature agents append requests here instead of editing shell-owned files (`src/lib/**`,
`src/components/**`, `src/providers/**`, `src/app/_layout.tsx`, root config). Each entry names the
requesting item, what is needed and why, and the workaround in place until the shell picks it up.

## mobile-business (item 29)

1. **Register `customers`, `inventory` and `reporting` in the container.**
   `src/lib/modules/customers.ts` (`wireSupabaseCustomers`), `src/lib/modules/inventory.ts`
   (`wireSupabaseInventory`) and `src/lib/modules/reporting.ts` (`wireSupabaseReporting`) follow
   the README wiring pattern; `container.ts` still has to add them:

   ```ts
   // AppContainer
   readonly customers: CustomersWiring;
   readonly inventory: InventoryWiring;
   readonly reporting: ReportingWiring;
   // createAppContainer
   customers: wireSupabaseCustomers({ client: supabase, ids, random }),
   inventory: wireSupabaseInventory({ client: supabase, entitlements: billing.entitlements, ids, clock }),
   reporting: wireSupabaseReporting({ client: supabase, clock, ids }),
   ```

   Then set those rows of the README "Wiring status" table to `wired`. Business mode reads them
   through `src/features/business/data/services.ts`, which types them as optional container
   members, so the registration needs no change in the feature: stock check, the customer search
   and quick view, Today's KPIs, trend and alerts, and the customer lookup of the quick invoice
   switch on by themselves. Until then those screens show a "not connected in this build" notice.
2. **Clear business-mode keys on every sign-out.** Business mode stores held bills and the chosen
   branch under `pravah.business.held-carts.v1` and `pravah.business.branch.v1` (grouped by user)
   and removes them with a sign-out task while business mode is open. A person who switched to
   customer mode before signing out keeps that data on the device (grouped under their user id, so
   nobody else sees it). Adding both keys to `USER_SCOPED_KEYS` in `src/lib/storage-keys.ts` closes
   that gap.
3. **Deep-link rows for business detail screens.** `routeForTarget` sends `businessClaim` to
   `/today?claimId=`, `businessInvoice` to `/billing?invoiceId=` and `businessProduct` to
   `/more?productId=`; the business tabs read those parameters and open the detail screen. Pointing
   the rows at `/manage/claims/[claimId]`, `/manage/invoices/[invoiceId]` and
   `/manage/stock/[productId]` directly saves a hop (update the parser test with them).
4. **Unused placeholder keys.** The business tabs no longer render `PlaceholderScreen`, so
   `placeholders.today`, `placeholders.billing`, `placeholders.businessScan` and
   `placeholders.orders` in both catalogs are unused and can be removed with the placeholders.
5. **A global icon mock for Jest.** `@expo/vector-icons` font assets cannot load under Jest
   ("Module … is missing from the asset registry"), so a component test that renders an Ionicons
   glyph mocks it locally (`src/features/business/pos/PaymentPanel.test.tsx`). One
   `jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons')` in `jest.setup.ts` would let every
   screen test render icons.
