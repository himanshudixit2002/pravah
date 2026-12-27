import { ok, type AsyncResult } from '@pravah/kernel';
import { generateDeliveryOtp, otpExpiry, otpHashInput } from '../domain/delivery-otp';
import { type Order } from '../domain/order';
import { type WriteMeta } from '../domain/ports';
import { ORDER_LIMITS } from '../domain/types';
import { type OrdersFulfillmentDeps } from './deps';

type OtpDeps = Pick<
  OrdersFulfillmentDeps,
  'orders' | 'settings' | 'otpSender' | 'hasher' | 'random'
>;

/**
 * Generates a delivery OTP, stores only its hash (a server-side write: the delivery person can
 * neither choose nor read the code, ADR-0077) and sends the code to the customer.
 */
export async function issueDeliveryOtp(
  deps: OtpDeps,
  order: Order,
  meta: WriteMeta,
): AsyncResult<Order> {
  const settings = await deps.settings.get(order.props.organizationId);
  if (!settings.ok) return settings;
  const code = generateDeliveryOtp(deps.random);
  const hash = await deps.hasher.sha256Hex(otpHashInput(order.id, code));
  const state = {
    issuedAt: meta.now,
    expiresAt: otpExpiry(meta.now, settings.value.otpTtlMinutes),
    attempts: 0,
    maxAttempts: ORDER_LIMITS.otpMaxAttempts,
  };
  const issued = order.issueOtp(state);
  if (!issued.ok) return issued;
  const saved = await deps.orders.issueOtp(order, { hash, state }, meta);
  if (!saved.ok) return saved;
  const sent = await deps.otpSender.send({
    organizationId: order.props.organizationId,
    orderId: order.id,
    orderNumber: order.props.number,
    userId: order.props.userId,
    customerId: order.props.customerId,
    phone: order.props.deliveryAddress?.phone ?? null,
    code,
    expiresAt: state.expiresAt,
  });
  return sent.ok ? ok(saved.value) : sent;
}
