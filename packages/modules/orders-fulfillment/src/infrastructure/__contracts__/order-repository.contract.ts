import { CommonErrors, Money } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type Order } from '../../domain/order';
import { historyDraft, type Actor } from '../../domain/timeline';
import { type OrdersContractFixture } from './fixture';

function value<T>(result: { ok: true; value: T } | { ok: false; error: { code: string } }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

async function confirmed(f: OrdersContractFixture): Promise<Order> {
  const placed = value(await f.orders.place(f.draft(), f.meta()));
  const order = placed.order;
  const actor: Actor = { kind: 'business', userId: f.memberId };
  const change = value(order.confirm(actor, f.meta().now));
  return value(
    await f.orders.saveTransition(order, change, order.props.version, { ...f.meta(), actor }),
  );
}

export const orderRepositoryContract: ContractSuite<OrdersContractFixture> = (factory) => {
  it('places orders with ORD numbers, one customer row per user and idempotent retries', async () => {
    const f = await factory();
    const draft = f.draft();
    const first = value(await f.orders.place(draft, f.meta()));
    expect(first.replayed).toBe(false);
    expect(first.order.props.number).toMatch(/^ORD\/\d{4}-\d{2}\/0001$/);
    const again = value(await f.orders.place(draft, f.meta()));
    expect(again).toMatchObject({ replayed: true });
    expect(again.order.id).toBe(first.order.id);
    const second = value(await f.orders.place(f.draft(), f.meta()));
    expect(second.order.props.number).toMatch(/0002$/);
    expect(second.order.props.customerId).toBe(first.order.props.customerId);
  });

  it('finds orders only within the organization or for the user who placed them', async () => {
    const f = await factory();
    const order = value(await f.orders.place(f.draft(), f.meta())).order;
    expect(value(await f.orders.findById(f.organizationId, order.id))?.id).toBe(order.id);
    expect(value(await f.orders.findById(f.otherOrganizationId, order.id))).toBeNull();
    expect(value(await f.orders.findForUser(f.shopperId, order.id))?.id).toBe(order.id);
    expect(value(await f.orders.findForUser(f.otherShopperId, order.id))).toBeNull();
  });

  it('saves transitions under optimistic concurrency with a status row on the timeline', async () => {
    const f = await factory();
    const actor: Actor = { kind: 'business', userId: f.memberId };
    const placed = value(await f.orders.place(f.draft(), f.meta())).order;
    const confirm = value(placed.confirm(actor, f.meta().now));
    const order = value(await f.orders.saveTransition(placed, confirm, 1, { ...f.meta(), actor }));
    expect(order.props).toMatchObject({ status: 'confirmed', version: 2 });
    const copy = value(await f.orders.findById(f.organizationId, order.id));
    if (copy === null) throw new Error('order missing');
    const pack = value(copy.pack(actor, f.meta().now));
    const conflict = await f.orders.saveTransition(copy, pack, 1, { ...f.meta(), actor });
    expect(conflict.ok || conflict.error.code).toBe(CommonErrors.Conflict.code);
    const history = value(await f.orders.history(f.organizationId, order.id));
    expect(history.map((h) => [h.kind, h.toStatus])).toEqual([
      ['status', 'placed'],
      ['status', 'confirmed'],
    ]);
  });

  it('pages newest first and keeps internal notes from the customer', async () => {
    const f = await factory();
    const a = value(await f.orders.place(f.draft(), f.meta())).order;
    f.advanceDays(0.001);
    const b = value(await f.orders.place(f.draft(), f.meta())).order;
    const page = value(
      await f.orders.list({
        organizationId: f.organizationId,
        statuses: null,
        paymentStatuses: null,
        method: null,
        branchIds: null,
        customerId: null,
        placedFrom: null,
        placedTo: null,
        search: null,
        page: { limit: 1 },
      }),
    );
    expect(page.items.map((o) => o.id)).toEqual([b.id]);
    expect(page.nextCursor).not.toBeNull();
    const meta = f.meta();
    value(
      await f.orders.addHistory(
        a,
        historyDraft('note', meta.actor, meta.now, { note: 'internal', visibility: 'internal' }),
        meta,
      ),
    );
    const mine = value(await f.orders.customerHistory(f.shopperId, a.id));
    expect(mine.some((h) => h.note === 'internal')).toBe(false);
    const all = value(await f.orders.history(f.organizationId, a.id));
    expect(all.some((h) => h.note === 'internal')).toBe(true);
  });

  it('links one invoice, counts each refund once and reports slot usage', async () => {
    const f = await factory();
    const order = await confirmed(f);
    const invoiceId = f.nextId<'InvoiceId'>();
    const linked = value(await f.orders.linkInvoice(order, invoiceId, true, f.meta()));
    expect(linked.props).toMatchObject({ invoiceId, stockIssuedBy: 'invoice' });
    const again = await f.orders.linkInvoice(linked, f.nextId<'InvoiceId'>(), true, f.meta());
    expect(again.ok || again.error.code).toBe('ORDER_INVOICE_MISMATCH');
    const paid = value(await f.orders.findById(f.organizationId, order.id));
    if (paid === null) throw new Error('order missing');
    value(
      await f.orders.recordPayment(
        paid,
        {
          paymentId: f.nextId<'PaymentId'>(),
          amount: paid.props.totals.total,
          capturedAt: f.meta().now,
        },
        f.meta(),
      ),
    );
    const fresh = value(await f.orders.findById(f.organizationId, order.id));
    if (fresh === null) throw new Error('order missing');
    const refundId = f.nextId<'RefundId'>();
    expect(fresh.recordRefund(Money.of(1000, fresh.props.currency)).ok).toBe(true);
    expect(
      value(
        await f.orders.recordRefund(
          fresh,
          { refundId, amount: Money.of(1000, fresh.props.currency) },
          f.meta(),
        ),
      ),
    ).toBe('recorded');
    expect(
      value(
        await f.orders.recordRefund(
          fresh,
          { refundId, amount: Money.of(1000, fresh.props.currency) },
          f.meta(),
        ),
      ),
    ).toBe('duplicate');
    const after = value(await f.orders.findById(f.organizationId, order.id));
    expect(after?.props.refunded.amount).toBe(1000n);
    const usage = value(await f.orders.slotUsage(f.organizationId, '2000-01-01', '2100-01-01'));
    expect(usage.size).toBe(0);
  });
};
