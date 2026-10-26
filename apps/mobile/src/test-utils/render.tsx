import { type Locale } from '@pravah/identity-access';
import { render } from '@testing-library/react-native';
import { type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createI18n } from '../lib/i18n';

/** A phone-sized frame so safe-area hooks return real insets in tests. */
export const TEST_SAFE_AREA = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** Renders with the real catalogs (en-IN by default) and safe-area metrics. */
export async function renderWithProviders(ui: ReactElement, locale: Locale = 'en-IN') {
  const i18n = await createI18n(locale);
  return render(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </SafeAreaProvider>,
  );
}
