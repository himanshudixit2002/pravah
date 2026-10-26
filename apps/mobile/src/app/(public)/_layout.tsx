import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';

export { ScreenErrorBoundary as ErrorBoundary };

/** Marketplace screens anyone can open, signed in or not (storefronts, products, draws, search). */
export default function PublicLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
