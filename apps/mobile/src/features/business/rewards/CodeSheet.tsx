import Ionicons from '@expo/vector-icons/Ionicons';
import { Money } from '@pravah/kernel';
import { BottomSheet, Button, Input, useTheme, useToast } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useContainer } from '@/providers/ContainerProvider';
import { normalizeCode, type AppliedCode } from '../cart/cart';
import { ScanSheet } from '../components/ScanSheet';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessServices } from '../data/services';
import { useLocale } from '../data/format';
import { useBusinessSession } from '../session/BusinessSession';
import { RedeemMessage } from './RedeemMessage';
import { viewOfCheck, viewOfFailure, type RedeemView } from './redeem-result';

export interface CodeSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onApply: (code: AppliedCode) => void;
  /** The bill before codes (minimum-spend rules); null while it cannot be priced. */
  readonly billTotal: Money | null;
  readonly customerId: string | null;
  readonly appliedCodes: readonly string[];
}

/**
 * A coupon or voucher at the counter: typed, or read from the customer's QR, then checked with
 * rewards' `ValidateCode` for this branch, customer and bill. A refusal says exactly why.
 */
export function CodeSheet(props: CodeSheetProps) {
  const { t } = useTranslation();
  const { rewards } = useBusinessServices();
  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={t('business.codes.title')}
      snapPoints={[0.7]}
      scrollable
      closeLabel={t('common.close')}
      testID="code-sheet"
    >
      {rewards === null ? (
        <UnavailableNotice description={t('business.unavailable.rewards')} />
      ) : (
        <CodeForm {...props} />
      )}
    </BottomSheet>
  );
}

function CodeForm({ onApply, onClose, billTotal, customerId, appliedCodes }: CodeSheetProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const { rewards } = useBusinessServices();
  const { branch, actorContext } = useBusinessSession();
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<RedeemView | null>(null);

  const check = async (raw: string) => {
    if (rewards === null || branch === null || billTotal === null) return;
    const entered = normalizeCode(raw);
    if (entered.length === 0) return;
    setChecking(true);
    setOutcome(null);
    const result = await rewards.validateCode(
      {
        code: entered,
        branchId: branch.id,
        customerId,
        billTotal: billTotal.toJSON(),
        appliedCodes,
      },
      actorContext(),
    );
    setChecking(false);
    const view = result.ok ? viewOfCheck(result.value, locale) : viewOfFailure(result.error);
    container.haptics.play(view.haptic);
    if (!result.ok || !result.value.valid) {
      setOutcome(view);
      return;
    }
    const { quote } = result.value;
    onApply({
      code: quote.code,
      kind: quote.kind,
      amount: Money.fromJSON(quote.amount),
      treatment: quote.treatment,
      campaignName: quote.campaignName,
      reservationId: quote.reservationId,
    });
    toast.show({ title: t('business.codes.applied', { code: quote.code }), tone: 'success' });
    setCode('');
    onClose();
  };

  return (
    <View className="gap-4">
      <Input
        label={t('business.codes.label')}
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        onSubmitEditing={() => void check(code)}
        testID="code-input"
      />
      <View className="flex-row gap-2">
        <Button
          variant="outline"
          label={t('business.codes.scan')}
          leftIcon={<Ionicons name="qr-code-outline" size={18} color={theme.colors.foreground} />}
          onPress={() => {
            setScanning(true);
          }}
        />
        <View className="flex-1">
          <Button
            label={t('business.codes.check')}
            fullWidth
            loading={checking}
            disabled={branch === null || billTotal === null}
            onPress={() => void check(code)}
            testID="code-check"
          />
        </View>
      </View>
      {outcome === null ? null : (
        <RedeemMessage view={outcome} acceptedTitle={t('business.codes.appliedTitle')} />
      )}
      <ScanSheet
        open={scanning}
        title={t('business.codes.scanTitle')}
        onClose={() => {
          setScanning(false);
        }}
        onScan={(scan) => {
          const scanned = rewards?.voucherCodeFromQr(scan.data) ?? scan.data;
          setCode(scanned);
          void check(scanned);
        }}
      />
    </View>
  );
}
