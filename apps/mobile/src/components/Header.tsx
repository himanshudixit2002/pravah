import { ChevronIcon, IconButton, Text, useTheme } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export interface HeaderProps {
  readonly title: string;
  readonly subtitle?: string | undefined;
  /** Shows a back button (stack screens); tab roots leave it out. */
  readonly onBack?: (() => void) | undefined;
  /** Actions on the right: icon buttons, the organization switcher, ... */
  readonly right?: ReactNode;
}

/** In-screen large title. Screens draw their own header so tabs and stacks look the same. */
export function Header({ title, subtitle, onBack, right }: HeaderProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <View className="flex-row items-center gap-2 pt-3 pb-2">
      {onBack ? (
        <IconButton
          icon={<ChevronIcon direction="left" color={theme.colors.foreground} size={14} />}
          accessibilityLabel={t('common.back')}
          variant="ghost"
          onPress={onBack}
        />
      ) : null}
      <View className="flex-1 gap-0.5">
        <Text variant="h2" numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySm" tone="muted" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}
