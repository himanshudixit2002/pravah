import { EmptyState, SectionHeader } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

export interface SectionProps {
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly actionLabel?: string | undefined;
  readonly onActionPress?: (() => void) | undefined;
  readonly testID?: string | undefined;
  readonly children: ReactNode;
}

/** A titled block of a screen (home sections, storefront parts). */
export function Section({
  title,
  subtitle,
  actionLabel,
  onActionPress,
  testID,
  children,
}: SectionProps) {
  return (
    <View className="gap-3" testID={testID}>
      <SectionHeader
        title={title}
        subtitle={subtitle}
        actionLabel={actionLabel}
        onActionPress={onActionPress}
      />
      {children}
    </View>
  );
}

/** Horizontally scrolling cards that bleed to the screen edge (the screen pads 16pt). */
export function HorizontalRail({
  children,
  accessibilityLabel,
}: {
  readonly children: ReactNode;
  readonly accessibilityLabel?: string | undefined;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="-mx-4"
      contentContainerClassName="gap-3 px-4"
      accessibilityLabel={accessibilityLabel}
    >
      {children}
    </ScrollView>
  );
}

/**
 * Inline notice for a block whose module is not wired yet (a storefront's reviews before the
 * reviews module lands): it keeps the layout honest without inventing content.
 */
export function ComingSoonNotice({ description }: { readonly description: string }) {
  const { t } = useTranslation();
  return <EmptyState fill={false} title={t('common.comingInThisBuild')} description={description} />;
}
