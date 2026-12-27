import { CommonErrors } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { ReturnRequest } from '../../domain/return-request';
import { type Actor } from '../../domain/timeline';
import { type OrdersContractFixture } from './fixture';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

export const returnRepositoryContract: ContractSuite<OrdersContractFixture> = (factory) => {
  it('takes one open request per delivered order and completes it into a returned order', async () => {
    const f = await factory();
    const business: Actor = { kind: 'business', userId: f.memberId };
    let order = value(
      await f.orders.place(f.draft({ method: 'pickup', deliveryAddress: null }), f.meta()),
    ).order;
    for (const step of ['confirm', 'pack', 'deliver'] as const) {
      const change =
        step === 'deliver'
          ? value(
              order.deliver(business, f.meta().now, {
                paymentCollected: true,
                requireProof: false,
              }),
            )
          : value(order[step](business, f.meta().now));
      order = value(
        await f.orders.saveTransition(order, change, order.props.version, {
          ...f.meta(),
          actor: business,
        }),
      );
    }
    const line = order.props.lines[0];
    if (line === undefined) throw new Error('no line');
    const request = value(
      ReturnRequest.request(order, {
        id: f.nextId<'OrderReturnId'>(),
        lines: [{ orderLineId: line.id, quantityScaled: line.quantity.scaled }],
        reason: 'Damaged',
        requestedBy: f.shopperId,
        now: f.meta().now,
      }),
    );
    const shopper: Actor = { kind: 'customer', userId: f.shopperId };
    const saved = value(await f.returns.request(order, request, { ...f.meta(), actor: shopper }));
    expect(saved.props.status).toBe('requested');
    const second = value(
      ReturnRequest.request(order, {
        id: f.nextId<'OrderReturnId'>(),
        lines: [{ orderLineId: line.id, quantityScaled: line.quantity.scaled }],
        reason: 'Again',
        requestedBy: f.shopperId,
        now: f.meta().now,
      }),
    );
    const refused = await f.returns.request(order, second, { ...f.meta(), actor: shopper });
    expect(refused.ok || refused.error.code).toBe('ORDER_RETURN_ALREADY_OPEN');
    expect(value(await f.returns.listForUser(f.shopperId, order.id)).map((r) => r.id)).toEqual([
      saved.id,
    ]);
    expect(value(await f.returns.findById(f.otherOrganizationId, saved.id))).toBeNull();
    value(saved.approve(f.memberId, 'ok', f.meta().now));
    const approved = value(await f.returns.decide(saved, { ...f.meta(), actor: business }));
    value(
      approved.complete(
        { refundRoute: 'offline', creditNoteId: null, refundId: null },
        f.meta().now,
      ),
    );
    order.recordRefund(approved.props.refundAmount);
    const change = value(order.markReturned(business, f.meta().now, null));
    const done = value(
      await f.returns.complete(order, approved, change, false, { ...f.meta(), actor: business }),
    );
    // The goods are refunded; the delivery fee in the total stays with the business.
    expect(done.order.props).toMatchObject({
      status: 'returned',
      paymentStatus: 'partially_refunded',
    });
    expect(done.order.props.refunded.equals(approved.props.refundAmount)).toBe(true);
    expect(done.request.props.status).toBe('completed');
  });
};

export const orderSettingsRepositoryContract: ContractSuite<OrdersContractFixture> = (factory) => {
  it('reads defaults at version 0 and saves under optimistic concurrency', async () => {
    const f = await factory();
    const initial = value(await f.settings.get(f.organizationId));
    expect(initial).toMatchObject({ version: 0, returnWindowDays: 7 });
    const saved = value(await f.settings.save({ ...initial, returnWindowDays: 10 }, 0));
    expect(saved).toMatchObject({ version: 1, returnWindowDays: 10 });
    const stale = await f.settings.save({ ...initial, returnWindowDays: 3 }, 0);
    expect(stale.ok || stale.error.code).toBe(CommonErrors.Conflict.code);
  });
};
