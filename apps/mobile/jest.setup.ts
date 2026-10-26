import 'react-native-gesture-handler/jestSetup';
import { setUpTests } from 'react-native-reanimated';

// Worklets' own Jest mock: synchronous runtimes instead of the UI thread. Gesture Handler asks
// Worklets for the UI runtime on import, which the real module cannot provide under Jest.
jest.mock('react-native-worklets', () =>
  jest.requireActual<object>('react-native-worklets/lib/module/mock'),
);

// Reanimated 4 under Jest: JS implementation, fake frame timers and animation matchers.
setUpTests();

// Native storage and connectivity modules have official in-memory mocks.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual<object>('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual<object>('@react-native-community/netinfo/jest/netinfo-mock.js'),
);

// The app validates EXPO_PUBLIC_* at import time (src/env.ts); tests get the local defaults.
process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
process.env.EXPO_PUBLIC_APP_URL = 'http://localhost:3000';
