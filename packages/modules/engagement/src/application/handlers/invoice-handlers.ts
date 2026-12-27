import { defineHandler, type EventHandler } from '@pravah/events';
import { Money, asId, ok } from '@pravah/kernel';
import { workerContext } from '../access';
import { type EngagementDeps } from '../deps';
import { type EarnPointsUseCase } from '../earn-points';
import { publishFrom } from '../events';
import { type QualifyReferralUseCase } from '../qualify-referral';

type HandlerDeps = Pick<
  EngagementDeps,
  'entries' | 'accounts' | 'programs' | 'publisher' | 'ids' | 'clock' | 'logger'
>;

/** `InvoiceIssued` → EarnPoints with the loyalty program's own rules (walk-in invoices earn nothing). */
export function earnPointsOnInvoiceHandler(
  deps: Pick<EngagementDeps, 'clock' | 'logger'>,
  earn: EarnPointsUseCase,
): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: 'engagement.earnPointsOnInvoice',
    event: 'InvoiceIssued',
    async handle(event) {
      const p = event.payload;
      if (p.customerId === null) return ok();
      const ctx = workerContext(deps, asId(p.organizationId), event.correlationId);
      const r = await earn.forInvoice(
        {
          organizationId: asId(p.organizationId),
          customerId: asId(p.customerId),
          invoiceId: asId(p.invoiceId),
          grandTotal: Money.fromJSON({
            amount: p.grandTotal.amount,
            currency: p.grandTotal.currency,
          }),
          issuedAt: new Date(p.issuedAt),
        },
        ctx,
      );
      return r.ok ? ok() : r;
    },
  });
}

/** `InvoiceIssued` → QualifyReferral for the referred customer's first qualifying invoice. */
export function qualifyReferralOnInvoiceHandler(
  deps: Pick<EngagementDeps, 'clock' | 'logger'>,
  qualify: QualifyReferralUseCase,
): EventHandler<'InvoiceIssued'> {
  return defineHandler({
    name: 'engagement.qualifyReferralOnInvoice',
    event: 'InvoiceIssued',
    async handle(event) {
      const p = event.payload;
      if (p.customerId === null) return ok();
      const ctx = workerContext(deps, asId(p.organizationId), event.correlationId);
      const r = await qualify.forInvoice(
        {
          organizationId: asId(p.organizationId),
          customerId: asId(p.customerId),
          invoiceId: asId(p.invoiceId),
          grandTotal: Money.fromJSON({
            amount: p.grandTotal.amount,
            currency: p.grandTotal.currency,
          }),
        },
        ctx,
      );
      return r.ok ? ok() : r;
    },
  });
}

/**
 * `InvoiceVoided` → eligibility: entries the invoice earned stop counting (`status = ineligible`, kept
 * for audit); entries of a draw that already started stay frozen (the draw-time re-check covers voids
 * up to the start).
 */
export function excludeEntriesOnInvoiceVoidedHandler(
  deps: HandlerDeps,
): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'engagement.excludeEntriesOnInvoiceVoided',
    event: 'InvoiceVoided',
    async handle(event) {
      const r = await deps.entries.markInvoiceVoided(
        asId(event.payload.organizationId),
        asId(event.payload.invoiceId),
      );
      return r.ok ? ok() : r;
    },
  });
}

/**
 * `InvoiceVoided` → loyalty void policy: the invoice's base points and multiplier bonuses are taken back
 * (`reverse_full`, `reverse_available`) or kept. Campaign reward points follow the campaign's own
 * clawback policy through `RewardRevoked`. Emits `PointsReversed`.
 */
export function reversePointsOnInvoiceVoidedHandler(
  deps: HandlerDeps,
): EventHandler<'InvoiceVoided'> {
  return defineHandler({
    name: 'engagement.reversePointsOnInvoiceVoided',
    event: 'InvoiceVoided',
    async handle(event) {
      const p = event.payload;
      const organizationId = asId<'OrganizationId'>(p.organizationId);
      const program = await deps.programs.find(organizationId);
      if (!program.ok) return program;
      if (program.value === null || program.value.voidPolicy === 'keep') return ok();
      const ctx = workerContext(deps, organizationId, event.correlationId);
      const writes = await deps.accounts.reverseInvoice(
        organizationId,
        asId(p.invoiceId),
        program.value.voidPolicy,
        ctx.clock.now(),
      );
      if (!writes.ok) return writes;
      await publishFrom(
        deps,
        ctx,
        writes.value.map((w) => w.account),
      );
      return ok();
    },
  });
}
