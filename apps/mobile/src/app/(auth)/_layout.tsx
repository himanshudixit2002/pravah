import { Stack } from 'expo-router';
import { ScreenErrorBoundary } from '@/components/ErrorBoundary';
import { useAuth } from '@/providers/AuthProvider';

export { ScreenErrorBoundary as ErrorBoundary };

/** Code entry is reachable only while signed out; the second step only while it is pending. */
export default function AuthLayout() {
  const { status } = useAuth();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needsTwoFactor'}>
        <Stack.Screen name="two-factor" />
      </Stack.Protected>
    </Stack>
  );
}
