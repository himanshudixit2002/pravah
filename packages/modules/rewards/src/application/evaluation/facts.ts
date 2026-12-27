import { Money, type CustomerId } from '@pravah/kernel';
import { type JsonObject, toJsonObject } from '../../domain/json';
import { type CustomerProfileFacts, type InvoiceSnapshot } from '../../domain/ports';
import { emptyPriorFacts, type PriorPurchaseFacts, type PurchaseRecord } from '../../domain/purchase';
import {
  type CustomerRuleFacts,
  type Facts,
  type LineFact,
  type PurchaseFacts,
  type SourceFacts,
} from '../../domain/rules/types';

/** The customer as the rules see them: today's segments and birthday, history before this purchase. */
export function customerRuleFacts(
  customerId: CustomerId,
  prior: PriorPurchaseFacts | null,
  profile: CustomerProfileFacts | null,
  currency: string,
): CustomerRuleFacts {
  const history = prior ?? emptyPriorFacts(currency);
  return {
    customerId,
    segmentIds: profile?.segmentIds ?? [],
    segmentKeys: profile?.segmentKeys ?? [],
    priorVisitCount: history.priorVisitCount,
    priorSpend: history.priorSpend,
    lastPurchaseAt: history.lastPurchaseAt,
    birthday: profile?.birthday ?? null,
  };
}

export function purchaseFactsOf(
  record: Pick<PurchaseRecord, 'total' | 'lines' | 'paymentMethods' | 'branchId' | 'issuedAt'>,
): PurchaseFacts {
  return {
    total: record.total,
    lines: record.lines,
    paymentMethods: record.paymentMethods,
    branchId: record.branchId,
    occurredAt: record.issuedAt,
  };
}

/** Facts for a ledger purchase (invoices and simulation). */
export function factsForPurchase(
  record: PurchaseRecord,
  prior: PriorPurchaseFacts | null,
  profile: CustomerProfileFacts | null,
  currency: string,
  source: SourceFacts,
): Facts {
  return {
    source,
    purchase: purchaseFactsOf(record),
    customer: record.customerId === null ? null : customerRuleFacts(record.customerId, prior, profile, currency),
  };
}

/** A ledger record from a sales invoice snapshot (claims by QR or number). */
export function purchaseFromSnapshot(snapshot: InvoiceSnapshot): PurchaseRecord {
  return {
    organizationId: snapshot.organizationId,
    invoiceId: snapshot.id,
    invoiceNumber: snapshot.number,
    customerId: snapshot.customerId,
    branchId: snapshot.branchId,
    issuedAt: snapshot.issuedAt,
    total: snapshot.grandTotal,
    lines: snapshot.lines,
    paymentMethods: snapshot.paymentMethods,
    fingerprint: snapshot.fingerprint,
    status: snapshot.voided ? 'void' : 'open',
  };
}

/** An external purchase known only by its total and date (uploaded invoice claims). */
export function externalPurchaseFacts(total: Money, occurredAt: Date): PurchaseFacts {
  const lines: readonly LineFact[] = [];
  return { total, lines, paymentMethods: [], branchId: null, occurredAt };
}

/** The facts as stored in the trace (JSON: money as minor units, dates as ISO, quantities scaled). */
export function factsJson(facts: Facts): JsonObject {
  return toJsonObject({
    source: facts.source,
    purchase: {
      total: facts.purchase.total.toJSON(),
      lines: facts.purchase.lines.map((l) => ({
        productId: l.productId,
        variantId: l.variantId,
        categoryId: l.categoryId,
        quantityScaled: l.quantityScaled.toString(),
        total: l.total.toJSON(),
      })),
      paymentMethods: facts.purchase.paymentMethods,
      branchId: facts.purchase.branchId,
      occurredAt: facts.purchase.occurredAt.toISOString(),
    },
    customer:
      facts.customer === null
        ? null
        : {
            customerId: facts.customer.customerId,
            segmentIds: facts.customer.segmentIds,
            priorVisitCount: facts.customer.priorVisitCount,
            priorSpend: facts.customer.priorSpend.toJSON(),
            lastPurchaseAt: facts.customer.lastPurchaseAt?.toISOString() ?? null,
            hasBirthday: facts.customer.birthday !== null,
          },
  });
}

export function zeroPurchase(currency: string, occurredAt: Date): PurchaseFacts {
  return externalPurchaseFacts(Money.zero(currency), occurredAt);
}
