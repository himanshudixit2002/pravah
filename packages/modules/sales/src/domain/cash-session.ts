import {
  CommonErrors,
  Money,
  err,
  ok,
  type BranchId,
  type DomainError,
  type OrganizationId,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { SalesErrors } from './errors';
import { type CashSessionId } from './ids';
import { type PaymentMethod } from './payment-record';

/** Amount per tender method; methods not present count as zero. */
export type MethodAmounts = ReadonlyMap<PaymentMethod, Money>;

export interface CashSessionProps {
  readonly id: CashSessionId;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId;
  readonly status: 'open' | 'closed';
  readonly currency: string;
  readonly openingFloat: Money;
  readonly openedBy: UserId | null;
  readonly openedAt: Date;
  readonly closedBy: UserId | null;
  readonly closedAt: Date | null;
  readonly expected: MethodAmounts | null;
  readonly counted: MethodAmounts | null;
  readonly variance: MethodAmounts | null;
  readonly varianceTotal: Money | null;
  readonly notes: string | null;
  readonly version: number;
}

export interface SessionTender {
  readonly method: PaymentMethod;
  /** The amount applied to the bill (change already handed back). */
  readonly amount: Money;
}

/**
 * What the till should hold per method: the opening float plus cash taken, and the card/UPI totals
 * the terminals should report. Refunds paid out of the drawer are not part of POS checkout.
 */
export function expectedTotals(openingFloat: Money, tenders: readonly SessionTender[]): Map<PaymentMethod, Money> {
  const out = new Map<PaymentMethod, Money>([['cash', openingFloat]]);
  for (const t of tenders) {
    out.set(t.method, (out.get(t.method) ?? Money.zero(openingFloat.currency)).add(t.amount));
  }
  return out;
}

/** Counted minus expected per method (shortage negative), over every method seen on either side. */
export function varianceOf(expected: MethodAmounts, counted: MethodAmounts, currency: string): Map<PaymentMethod, Money> {
  const methods = new Set<PaymentMethod>([...expected.keys(), ...counted.keys()]);
  const out = new Map<PaymentMethod, Money>();
  for (const m of [...methods].sort()) {
    const zero = Money.zero(currency);
    out.set(m, (counted.get(m) ?? zero).subtract(expected.get(m) ?? zero));
  }
  return out;
}

/** End-of-day cash close per branch: open with a float, close with what was counted. */
export class CashSession {
  private constructor(private props: CashSessionProps) {}

  static open(input: {
    id: CashSessionId;
    organizationId: OrganizationId;
    branchId: BranchId;
    openingFloat: Money;
    openedBy: UserId | null;
    now: Date;
    notes: string | null;
  }): Result<CashSession, DomainError> {
    if (input.openingFloat.isNegative()) {
      return err(CommonErrors.ValidationFailed({ field: 'openingFloat', reason: 'cannot be negative' }));
    }
    return ok(
      new CashSession({
        id: input.id,
        organizationId: input.organizationId,
        branchId: input.branchId,
        status: 'open',
        currency: input.openingFloat.currency.code,
        openingFloat: input.openingFloat,
        openedBy: input.openedBy,
        openedAt: input.now,
        closedBy: null,
        closedAt: null,
        expected: null,
        counted: null,
        variance: null,
        varianceTotal: null,
        notes: input.notes,
        version: 1,
      }),
    );
  }

  static rehydrate(props: CashSessionProps): CashSession {
    return new CashSession({ ...props });
  }

  get id(): CashSessionId {
    return this.props.id;
  }
  get isOpen(): boolean {
    return this.props.status === 'open';
  }

  snapshot(): CashSessionProps {
    return { ...this.props };
  }

  close(input: {
    counted: MethodAmounts;
    tenders: readonly SessionTender[];
    closedBy: UserId | null;
    now: Date;
    notes: string | null;
  }): Result<void, DomainError> {
    if (!this.isOpen) return err(SalesErrors.CashSessionNotOpen({ sessionId: this.props.id }));
    for (const [method, amount] of input.counted) {
      if (amount.isNegative() || amount.currency.code !== this.props.currency) {
        return err(CommonErrors.ValidationFailed({ field: `counted.${method}` }));
      }
    }
    const expected = expectedTotals(this.props.openingFloat, input.tenders);
    const variance = varianceOf(expected, input.counted, this.props.currency);
    this.props = {
      ...this.props,
      status: 'closed',
      closedBy: input.closedBy,
      closedAt: input.now,
      expected,
      counted: new Map(input.counted),
      variance,
      varianceTotal: Money.sum([...variance.values()], this.props.currency),
      notes: input.notes ?? this.props.notes,
      version: this.props.version + 1,
    };
    return ok();
  }
}
