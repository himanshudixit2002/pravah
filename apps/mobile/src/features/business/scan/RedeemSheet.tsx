import { BottomSheet, Button, Card, Money, Spinner, Text } from '@pravah/ui-native';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useContainer } from '@/providers/ContainerProvider';
import { unwrapAsync } from '@/lib/errors';
import { formatDate, formatMoney, useLocale } from '../data/format';
import { type RedemptionDto } from '../data/gateways/rewards';
import { requireService } from '../data/not-connected';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { RedeemMessage } from '../rewards/RedeemMessage';
import {
  viewOfCheck,
  viewOfFailure,
  viewOfRedeem,
  type RedeemView,
} from '../rewards/redeem-result';

export interface RedeemSheetProps {
  /** The voucher code read from the customer's QR; null keeps the sheet closed. */
  readonly code: string | null;
  readonly onClose: () => void;
}

/**
 * In-store redemption: the voucher is checked for this branch (value, gift, customer, expiry),
 * the cashier confirms, then `RedeemVoucher` runs atomically. Success and every refusal get their
 * own words and haptic.
 */
export function RedeemSheet({ code, onClose }: RedeemSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={code !== null}
      onClose={onClose}
      title={t('business.redeemSheet.title')}
      snapPoints={[0.7]}
      scrollable
      closeLabel={t('common.close')}
      testID="redeem-sheet"
    >
      {code === null ? null : <RedeemBody key={code} code={code} onDone={onClose} />}
    </BottomSheet>
  );
}

function RedeemBody({ code, onDone }: { readonly code: string; readonly onDone: () => void }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const container = useContainer();
  const { rewards } = useBusinessServices();
  const { branch, timezone, actorContext, can } = useBusinessSession();
  const [idempotencyKey] = useState(() => container.ids.next());
  const [redeeming, setRedeeming] = useState(false);
  const [outcome, setOutcome] = useState<{
    view: RedeemView;
    redemption: RedemptionDto | null;
  } | null>(null);
  const check = useQuery({
    queryKey: ['rewards', 'voucher-check', code, branch?.id ?? 'none'],
    queryFn: () =>
      unwrapAsync(
        requireService(rewards, 'rewards').checkVoucher(
          { code, branchId: branch?.id ?? '' },
          actorContext(),
        ),
      ),
    enabled: rewards !== null && branch !== null,
    meta: { persist: false },
    staleTime: 0,
    retry: false,
  });

  const redeem = async () => {
    if (rewards === null || branch === null) return;
    setRedeeming(true);
    const result = await rewards.redeemVoucher(
      { code, branchId: branch.id, idempotencyKey },
      actorContext(),
    );
    setRedeeming(false);
    const view = result.ok ? viewOfRedeem(result.value) : viewOfFailure(result.error);
    container.haptics.play(view.haptic);
    setOutcome({
      view,
      redemption: result.ok && result.value.redeemed ? result.value.redemption : null,
    });
  };

  if (branch === null) return <Text tone="muted">{t('business.pos.noBranch')}</Text>;
  if (check.isPending) return <Spinner accessibilityLabel={t('business.redeemSheet.checking')} />;
  if (outcome !== null) {
    return (
      <View className="gap-4">
        <RedeemMessage
          view={outcome.view}
          acceptedTitle={t('business.redeemSheet.redeemedTitle')}
          testID="redeem-outcome"
        />
        {outcome.redemption === null ? null : (
          <Text variant="bodySm" tone="muted">
            {t('business.redeemSheet.redeemedValue', {
              value: formatMoney(outcome.redemption.value, locale),
            })}
          </Text>
        )}
        <Button label={t('common.done')} fullWidth onPress={onDone} />
      </View>
    );
  }
  const view = check.isError
    ? viewOfFailure(check.error)
    : check.data === undefined
      ? null
      : viewOfCheck(check.data, locale);
  if (view?.status !== 'accepted' || check.data?.valid !== true) {
    return (
      <View className="gap-4">
        {view === null ? null : (
          <RedeemMessage view={view} acceptedTitle={t('business.redeemSheet.validTitle')} />
        )}
        {view?.retryable === true ? (
          <Button
            variant="outline"
            label={t('common.retry')}
            onPress={() => void check.refetch()}
          />
        ) : null}
        <Button variant="ghost" label={t('common.close')} onPress={onDone} />
      </View>
    );
  }
  const { quote } = check.data;
  return (
    <View className="gap-4">
      <Card variant="outline" padding="md">
        <View className="gap-1">
          <Text variant="label" tone="muted">
            {quote.campaignName ?? t('business.redeemSheet.voucher')}
          </Text>
          <Money value={quote.amount} locale={locale} variant="h2" />
          {quote.giftName === null ? null : (
            <Text variant="bodySm">{t('business.redeemSheet.gift', { gift: quote.giftName })}</Text>
          )}
          {quote.customerName === null ? null : (
            <Text variant="bodySm">
              {t('business.redeemSheet.customer', { name: quote.customerName })}
            </Text>
          )}
          {quote.expiresAt === null ? null : (
            <Text variant="caption" tone="muted">
              {t('business.redeemSheet.expires', {
                date: formatDate(quote.expiresAt, locale, timezone),
              })}
            </Text>
          )}
          <Text variant="mono" tone="muted">
            {quote.code}
          </Text>
        </View>
      </Card>
      {can('voucher.redeem') ? (
        <Button
          label={t('business.redeemSheet.confirm')}
          size="lg"
          fullWidth
          loading={redeeming}
          onPress={() => void redeem()}
          testID="redeem-confirm"
        />
      ) : (
        <Text tone="muted">{t('business.redeemSheet.notAllowed')}</Text>
      )}
    </View>
  );
}
