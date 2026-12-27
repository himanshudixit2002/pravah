import Ionicons from '@expo/vector-icons/Ionicons';
import { Card, Text, useTheme } from '@pravah/ui-native';
import { type ComponentProps } from 'react';
import { View } from 'react-native';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export interface Shortcut {
  readonly key: string;
  readonly label: string;
  readonly icon: IconName;
  readonly onPress: () => void;
  readonly testID?: string | undefined;
}

/** Two-column grid of large tap targets into a tab's sub-screens (claims, draws, loyalty...). */
export function ShortcutGrid({ items }: { readonly items: readonly Shortcut[] }) {
  const { theme } = useTheme();
  return (
    <View className="flex-row flex-wrap gap-3">
      {items.map((item) => (
        <Card
          key={item.key}
          variant="outline"
          padding="md"
          onPress={item.onPress}
          accessibilityLabel={item.label}
          testID={item.testID}
          containerStyle={{ flexBasis: '47%', flexGrow: 1 }}
        >
          <View className="flex-row items-center gap-3">
            <Ionicons name={item.icon} size={22} color={theme.colors.primary} />
            <Text variant="label" className="flex-1" numberOfLines={2}>
              {item.label}
            </Text>
          </View>
        </Card>
      ))}
    </View>
  );
}
