import { EmptyState } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type Edge } from 'react-native-safe-area-context';
import { Screen } from './Screen';

export interface PlaceholderScreenProps {
  readonly title: string;
  /** What this screen will do, shown until the feature item replaces the screen. */
  readonly description: string;
  readonly testID: string;
  readonly edges?: readonly Edge[];
  readonly onBack?: (() => void) | undefined;
  /** Live shell content shown above the notice (permission prompt, switchers, scanner). */
  readonly children?: ReactNode;
}

/**
 * A navigable screen whose feature arrives in a later item (mobile-customer / mobile-business);
 * it keeps routes, tabs and deep links real in the meantime.
 */
export function PlaceholderScreen({
  title,
  description,
  testID,
  edges,
  onBack,
  children,
}: PlaceholderScreenProps) {
  const { t } = useTranslation();
  return (
    <Screen title={title} testID={testID} onBack={onBack} {...(edges ? { edges } : {})}>
      {children}
      <EmptyState fill={false} title={t('common.comingInThisBuild')} description={description} />
    </Screen>
  );
}
