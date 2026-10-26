import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CreditNoteReturnLine, type CreditNoteReturnSource } from '../domain/ports';

/**
 * Production default: sales returns credit-note goods synchronously by calling `inventory_return`
 * inside its credit-note function (LLD, "Contracts with other modules"), and `CreditNoteIssued`
 * carries no lines, so the worker has nothing left to return.
 */
export class SalesReturnsStockSynchronously implements CreditNoteReturnSource {
  returnedLines(
    _organizationId: OrganizationId,
    _creditNoteId: string,
  ): AsyncResult<CreditNoteReturnLine[]> {
    return Promise.resolve(ok([]));
  }
}

/** Tests and demos register the goods each credit note returns. */
export class InMemoryCreditNoteReturnSource implements CreditNoteReturnSource {
  private readonly lines = new Map<string, CreditNoteReturnLine[]>();

  register(
    organizationId: OrganizationId,
    creditNoteId: string,
    lines: readonly CreditNoteReturnLine[],
  ): void {
    this.lines.set(`${organizationId}|${creditNoteId}`, [...lines]);
  }

  returnedLines(
    organizationId: OrganizationId,
    creditNoteId: string,
  ): AsyncResult<CreditNoteReturnLine[]> {
    return Promise.resolve(ok(this.lines.get(`${organizationId}|${creditNoteId}`) ?? []));
  }
}
