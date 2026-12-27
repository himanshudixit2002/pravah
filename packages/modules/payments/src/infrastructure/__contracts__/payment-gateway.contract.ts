import { Money } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type DateWindow, type PaymentGateway } from '../../domain/gateway';

export interface GatewayContractSubject {
  readonly gateway: PaymentGateway;
  /** Plays the payer for a live adapter: completes checkout for the order, returns the payment id. */
  readonly pay: (gatewayOrderId: string) => Promise<string>;
  /** A window that contains every payment the subject creates (for `listPayments`). */
  readonly window: DateWindow;
}

const display = {
  name: 'Chai Point',
  description: 'Invoice INV/2026-27/0042',
  prefill: { name: 'Ravi', email: null, contact: '+919812345678' },
  themeColor: '#4F46E5',
};
const inr = (minor: number) => Money.of(minor, 'INR');
const notes = { pravah_payment_id: 'eeeeeeee-0000-4000-8000-000000000001' };

/**
 * The shared suite every `PaymentGateway` adapter must pass. `supportsLive: false` checks the
 * "not configured" shape (Stripe today): every operation refuses with `PAYMENTS_GATEWAY_NOT_CONFIGURED`.
 */
export function paymentGatewayContract(mode: {
  readonly supportsLive: boolean;
}): ContractSuite<GatewayContractSubject> {
  return (factory) => {
    it(`declares supportsLive = ${mode.supportsLive}`, async () => {
      const { gateway } = await factory();
      expect(gateway.supportsLive).toBe(mode.supportsLive);
      expect(['mock', 'razorpay', 'stripe']).toContain(gateway.provider);
    });

    if (!mode.supportsLive) {
      it('refuses every operation as not configured', async () => {
        const { gateway, window } = await factory();
        const results = await Promise.all([
          gateway.createOrder({ amount: inr(100), receipt: 'r', notes, display }),
          gateway.capturePayment('pay_1', inr(100)),
          gateway.fetchPayment('pay_1'),
          gateway.listPayments(window),
          gateway.createPaymentLink({
            amount: inr(100),
            description: 'x',
            customer: { name: null, email: null, contact: null },
            notes,
            expiresAt: null,
            referenceId: 'l',
          }),
          gateway.cancelPaymentLink('plink_1'),
          gateway.createRefund({
            gatewayPaymentId: 'pay_1',
            amount: inr(100),
            receipt: 'r',
            notes,
            reverseTransfers: false,
          }),
          gateway.createSubscription({
            gatewayPlanId: 'plan_1',
            totalCount: 12,
            notes,
            startAt: null,
          }),
          gateway.cancelSubscription('sub_1', true),
          gateway.createTransfer({
            gatewayPaymentId: 'pay_1',
            linkedAccountId: 'acc_1',
            amount: inr(100),
            notes,
          }),
          gateway.listSettlements(window),
        ]);
        const describe = gateway.describeCheckout({
          orderId: 'order_1',
          amount: inr(100),
          notes,
          display,
        });
        for (const result of [...results, describe]) {
          expect(!result.ok && result.error.code).toBe('PAYMENTS_GATEWAY_NOT_CONFIGURED');
        }
      });
      return;
    }

    it('creates an order whose checkout descriptor carries the public key, order, amount and display', async () => {
      const { gateway } = await factory();
      const order = await gateway.createOrder({
        amount: inr(118_000),
        receipt: 'receipt-1',
        notes,
        display,
      });
      expect(order.ok).toBe(true);
      if (!order.ok) return;
      expect(order.value.gatewayOrderId).not.toBe('');
      expect(order.value.amount.equals(inr(118_000))).toBe(true);
      expect(order.value.checkout).toMatchObject({
        orderId: order.value.gatewayOrderId,
        name: 'Chai Point',
        description: 'Invoice INV/2026-27/0042',
        notes,
      });
      expect(order.value.checkout.keyId.length).toBeGreaterThan(0);
      const again = gateway.describeCheckout({
        orderId: order.value.gatewayOrderId,
        amount: inr(118_000),
        notes,
        display,
      });
      expect(again.ok && again.value.keyId).toBe(order.value.checkout.keyId);
    });

    it('reports a paid order as a captured payment and lists it in its window', async () => {
      const { gateway, pay, window } = await factory();
      const order = await gateway.createOrder({
        amount: inr(50_000),
        receipt: 'receipt-2',
        notes,
        display,
      });
      if (!order.ok) throw new Error(order.error.toString());
      const paymentId = await pay(order.value.gatewayOrderId);
      const payment = await gateway.fetchPayment(paymentId);
      expect(payment.ok && payment.value).toMatchObject({
        status: 'captured',
        gatewayOrderId: order.value.gatewayOrderId,
      });
      expect(payment.ok && payment.value.amount.equals(inr(50_000))).toBe(true);
      const listed = await gateway.listPayments(window);
      expect(listed.ok && listed.value.map((p) => p.gatewayPaymentId)).toContain(paymentId);
      expect((await gateway.fetchPayment('pay_does_not_exist')).ok).toBe(false);
    });

    it('refunds in parts up to the captured amount and refuses more', async () => {
      const { gateway, pay } = await factory();
      const order = await gateway.createOrder({
        amount: inr(10_000),
        receipt: 'receipt-3',
        notes,
        display,
      });
      if (!order.ok) throw new Error(order.error.toString());
      const paymentId = await pay(order.value.gatewayOrderId);
      const refund = (amount: number) =>
        gateway.createRefund({
          gatewayPaymentId: paymentId,
          amount: inr(amount),
          receipt: `rfnd-${amount}`,
          notes,
          reverseTransfers: false,
        });
      const first = await refund(4_000);
      expect(first.ok && first.value).toMatchObject({ gatewayPaymentId: paymentId });
      expect(first.ok && ['pending', 'processed']).toContain(first.ok ? first.value.status : '');
      expect((await refund(6_001)).ok).toBe(false);
      expect((await refund(6_000)).ok).toBe(true);
      const after = await gateway.fetchPayment(paymentId);
      expect(after.ok && after.value.refunded.equals(inr(10_000))).toBe(true);
    });

    it('creates and cancels payment links and subscriptions', async () => {
      const { gateway } = await factory();
      const link = await gateway.createPaymentLink({
        amount: inr(25_000),
        description: 'Invoice INV/2026-27/0043',
        customer: { name: 'Ravi', email: null, contact: '+919812345678' },
        notes,
        expiresAt: null,
        referenceId: 'link-1',
      });
      expect(link.ok && link.value.status).toBe('created');
      expect(link.ok && link.value.shortUrl.startsWith('https://')).toBe(true);
      if (!link.ok) return;
      const cancelled = await gateway.cancelPaymentLink(link.value.gatewayLinkId);
      expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
      const subscription = await gateway.createSubscription({
        gatewayPlanId: 'plan_growth',
        totalCount: 12,
        notes,
        startAt: null,
      });
      expect(subscription.ok && subscription.value.status).toBe('created');
      if (!subscription.ok) return;
      const stopped = await gateway.cancelSubscription(
        subscription.value.gatewaySubscriptionId,
        false,
      );
      expect(stopped.ok && stopped.value.status).toBe('cancelled');
    });

    it('transfers a captured payment to a linked account, never more than the payment', async () => {
      const { gateway, pay } = await factory();
      const order = await gateway.createOrder({
        amount: inr(20_000),
        receipt: 'receipt-4',
        notes,
        display,
      });
      if (!order.ok) throw new Error(order.error.toString());
      const paymentId = await pay(order.value.gatewayOrderId);
      const tooMuch = await gateway.createTransfer({
        gatewayPaymentId: paymentId,
        linkedAccountId: 'acc_linked',
        amount: inr(20_001),
        notes,
      });
      expect(tooMuch.ok).toBe(false);
      const transfer = await gateway.createTransfer({
        gatewayPaymentId: paymentId,
        linkedAccountId: 'acc_linked',
        amount: inr(19_600),
        notes,
      });
      expect(transfer.ok && transfer.value).toMatchObject({
        gatewayPaymentId: paymentId,
        linkedAccountId: 'acc_linked',
      });
      expect(transfer.ok && transfer.value.amount.equals(inr(19_600))).toBe(true);
      const settlements = await gateway.listSettlements({
        from: new Date(0),
        to: new Date(8.64e15),
      });
      expect(settlements.ok).toBe(true);
    });
  };
}
