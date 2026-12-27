import { BottomSheet, Text, useToast } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useContainer } from '@/providers/ContainerProvider';
import { type CartController } from '../cart/cart-state';
import { type CartTotals } from '../cart/pricing';
import { useBusinessErrorMessage } from '../data/errors';
import { useBusinessServices } from '../data/services';
import { useLocale } from '../data/format';
import { useBusinessSession } from '../session/BusinessSession';
import { PaymentPanel } from './PaymentPanel';
import { usePosCheckout } from './use-sales';

export interface PaymentSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly controller: CartController;
  readonly totals: CartTotals;
}

/**
 * Taking payment for the bill: the split-payment panel, then `PosCheckout` with an idempotency
 * key made once per opening (a retried tap after a dropped connection cannot charge twice). The
 * receipt opens on success and the counter starts a fresh bill.
 */
export function PaymentSheet({ open, onClose, controller, totals }: PaymentSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('business.payment.title')}
      snapPoints={[0.92]}
      scrollable
      closeLabel={t('common.close')}
      testID="payment-sheet"
    >
      {open ? <PaymentBody onClose={onClose} controller={controller} totals={totals} /> : null}
    </BottomSheet>
  );
}

function PaymentBody({ onClose, controller, totals }: Omit<PaymentSheetProps, 'open'>) {
  const { t } = useTranslation();
  const toast = useToast();
  const router = useRouter();
  const locale = useLocale();
  const online = useOnlineStatus();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { sales } = useBusinessServices();
  const { branch, can } = useBusinessSession();
  const checkout = usePosCheckout();
  const [idempotencyKey] = useState(() => container.ids.next());

  const blockedReason =
    sales === null
      ? t('business.unavailable.sales')
      : branch === null
        ? t('business.pos.noBranch')
        : !can('pos.use')
          ? t('business.pos.notAllowed')
          : !online
            ? t('business.pos.offline')
            : null;

  return (
    <>
      <PaymentPanel
        grandTotal={totals.grandTotal}
        voucherTotal={totals.voucherTenders}
        hasCustomer={controller.cart.customer !== null}
        locale={locale}
        newId={() => container.ids.next()}
        completing={checkout.isPending}
        blockedReason={blockedReason}
        onComplete={(plan) => {
          if (branch === null) return;
          checkout.mutate(
            { cart: controller.cart, totals, plan, branchId: branch.id, idempotencyKey },
            {
              onSuccess: (invoice) => {
                container.haptics.play('actionConfirmed');
                controller.dispatch({ type: 'clear' });
                onClose();
                toast.show({
                  title: t('business.pos.saleDone', { number: invoice.number ?? '' }),
                  tone: 'success',
                });
                router.push({
                  pathname: '/manage/invoices/[invoiceId]',
                  params: { invoiceId: invoice.id },
                });
              },
              onError: () => {
                container.haptics.play('actionFailed');
              },
            },
          );
        }}
      />
      {checkout.isError ? (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert" className="mt-3">
          {describeError(checkout.error).message}
        </Text>
      ) : null}
    </>
  );
}
