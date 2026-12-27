import { palette } from '@pravah/design-tokens';
import { Button, Spinner, Text } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useBack } from '@/hooks/useBack';
import { useErrorMessage } from '@/hooks/useErrorMessage';
import { PayloadQrCode } from '@/features/customer/qr/PayloadQrCode';
import { useVoucherQr } from '@/features/customer/wallet/use-wallet';

/** Light field and dark modules in both themes: scanners read best at full contrast. */
const FIELD = palette.stone[0];
const INK = palette.stone[950];
const SIDE_GUTTER = 32;
const MAX_QR = 420;

/**
 * The redemption QR as large as the screen allows on a white field, for a cashier's scanner.
 * Raising the screen brightness needs `expo-brightness`, which this build does not ship
 * (apps/mobile/SHELL_REQUESTS.md); maximum contrast and size stand in for it.
 */
export default function VoucherQrScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const describeError = useErrorMessage();
  const { width, height } = useWindowDimensions();
  const { voucherId } = useLocalSearchParams<{ voucherId: string }>();
  const { available, query } = useVoucherQr(voucherId);
  const size = Math.min(width - SIDE_GUTTER * 2, height * 0.6, MAX_QR);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: FIELD }} testID="voucher-qr-screen">
      <View className="flex-1 items-center justify-center gap-6 px-8">
        {query.data ? (
          <>
            <PayloadQrCode
              payload={query.data.payload}
              size={size}
              level="Q"
              accessibilityLabel={t('customer.voucher.fullScreenLabel')}
            />
            <Text
              variant="h3"
              selectable
              style={{ color: INK, letterSpacing: 3 }}
              accessibilityLabel={t('customer.voucher.codeLabel', { code: query.data.code })}
            >
              {query.data.code}
            </Text>
            <Text variant="bodySm" align="center" style={{ color: INK }}>
              {t('customer.voucher.fullScreenHint')}
            </Text>
          </>
        ) : query.isError || !available ? (
          <Text align="center" style={{ color: INK }}>
            {available ? describeError(query.error).message : t('customer.unavailable.wallet')}
          </Text>
        ) : (
          <Spinner accessibilityLabel={t('common.loading')} />
        )}
      </View>
      <View className="px-8 pb-6">
        <Button label={t('common.done')} onPress={back} fullWidth size="lg" />
      </View>
    </SafeAreaView>
  );
}
