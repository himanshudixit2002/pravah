import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';

export { ScreenErrorBoundary as ErrorBoundary };

/** Business mode for the active organization: the tabs plus the screens the business item adds. */
export default function BusinessLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
