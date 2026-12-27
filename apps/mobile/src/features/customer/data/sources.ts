import { type AppContainer } from '@/lib/container';
import { type CheckoutSource } from './checkout';
import { type EngagementSource } from './engagement';
import { type LinkingSource } from './linking';
import { type MarketplaceSource } from './marketplace';
import { type PurchasesSource } from './purchases';
import { type ReviewsSource } from './reviews';
import { type RewardsSource } from './rewards';

/**
 * The data ports behind the customer screens, one per module family. Screens reach them only
 * through the hooks in this feature, so wiring a module changes `createContainerSources` and
 * nothing else. `null` means the module is not wired into the composition root yet: its screens
 * render the "coming in this build" state instead of data (never invented data).
 */
export interface CustomerSources {
  readonly marketplace: MarketplaceSource | null;
  readonly rewards: RewardsSource | null;
  readonly purchases: PurchasesSource | null;
  readonly checkout: CheckoutSource | null;
  readonly engagement: EngagementSource | null;
  readonly reviews: ReviewsSource | null;
  readonly linking: LinkingSource | null;
}

export type CustomerSourceName = keyof CustomerSources;

/**
 * Binds the ports to the app's composition root. Identity-access and notifications screens call
 * `useContainer()` directly (both are wired); the modules below are not in `AppContainer` yet
 * (README "Wiring status"), so their ports stay unbound. `apps/mobile/SHELL_REQUESTS.md` lists the
 * container entries each one needs and the adapter to add here when it lands.
 */
export function createContainerSources(_container: AppContainer): CustomerSources {
  return {
    marketplace: null,
    rewards: null,
    purchases: null,
    checkout: null,
    engagement: null,
    reviews: null,
    linking: null,
  };
}
