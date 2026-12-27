import { Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type UserFacingError } from '@/hooks/useErrorMessage';

/** A form or action failure: the translated message, then the stable code for support. */
export function InlineError({ error }: { readonly error: UserFacingError | null }) {
  const { t } = useTranslation();
  if (error === null) return null;
  return (
    <View accessible accessibilityRole="alert" className="gap-1">
      <Text tone="danger">{error.message}</Text>
      <Text variant="caption" tone="muted">
        {t('errors.code', { code: error.code })}
      </Text>
    </View>
  );
}
