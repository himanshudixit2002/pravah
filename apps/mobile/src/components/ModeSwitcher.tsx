import { SegmentedControl, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type AppMode } from '../lib/mode';

export interface ModeSwitcherProps {
  readonly mode: AppMode;
  /** Business mode needs at least one organization membership. */
  readonly businessAvailable: boolean;
  readonly onChange: (mode: AppMode) => void;
}

/**
 * Customer / business toggle for Profile and More. Business stays visible but disabled for people
 * without a membership, with a line saying how it becomes available.
 */
export function ModeSwitcher({ mode, businessAvailable, onChange }: ModeSwitcherProps) {
  const { t } = useTranslation();
  return (
    <View className="gap-2" testID="mode-switcher">
      <SegmentedControl<AppMode>
        accessibilityLabel={t('mode.label')}
        value={mode}
        onChange={onChange}
        options={[
          { value: 'customer', label: t('mode.customer') },
          { value: 'business', label: t('mode.business'), disabled: !businessAvailable },
        ]}
      />
      {businessAvailable ? null : (
        <Text variant="caption" tone="muted">
          {t('mode.businessUnavailable')}
        </Text>
      )}
    </View>
  );
}
