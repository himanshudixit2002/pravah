import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';
import { useCartSignOutCleanup } from '@/features/customer/cart/use-cart';

export { ScreenErrorBoundary as ErrorBoundary };

/**
 * Customer mode: the tabs, plus the detail screens pushed on top of them. The cart is a
 * gesture-driven form sheet and the voucher QR a full-screen modal for the cashier's scanner.
 */
export default function CustomerLayout() {
  useCartSignOutCleanup();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="purchases/cart"
        options={{
          presentation: 'formSheet',
          sheetAllowedDetents: [0.6, 0.95],
          sheetGrabberVisible: true,
        }}
      />
      <Stack.Screen
        name="wallet/vouchers/[voucherId]/qr"
        options={{ presentation: 'fullScreenModal', animation: 'fade' }}
      />
    </Stack>
  );
}
