import { View } from 'react-native';

/**
 * Stand-in for `@expo/vector-icons` glyph components in component tests: the real ones load their
 * font through expo-font, which needs Metro's asset registry. Test files mock the icon module with
 * `jest.mock('@expo/vector-icons/Ionicons', () => jest.requireActual('../testing/icon-stub'))`.
 */
export default function IconStub({
  name,
  accessibilityLabel,
}: {
  readonly name: string;
  readonly accessibilityLabel?: string | undefined;
}) {
  return <View testID={`icon-${name}`} accessibilityLabel={accessibilityLabel} />;
}
