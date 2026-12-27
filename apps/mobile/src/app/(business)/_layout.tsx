import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';
import { PosCartProvider } from '@/features/business/cart/cart-state';
import { BusinessSessionProvider } from '@/features/business/session/BusinessSession';

export { ScreenErrorBoundary as ErrorBoundary };

/**
 * Business mode for the active organization: the session (membership, branch) resolves once for
 * every screen, and the counter's bill lives above the stack so it survives navigation.
 */
export default function BusinessLayout() {
  return (
    <BusinessSessionProvider>
      <PosCartProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </PosCartProvider>
    </BusinessSessionProvider>
  );
}
