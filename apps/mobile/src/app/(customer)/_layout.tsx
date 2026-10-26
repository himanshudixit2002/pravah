import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';

export { ScreenErrorBoundary as ErrorBoundary };

/** Customer mode: the tabs, plus the detail screens the customer item pushes on top of them. */
export default function CustomerLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
