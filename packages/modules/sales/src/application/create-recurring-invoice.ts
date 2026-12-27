import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { resolvePlaceOfSupply } from '../domain/customer-snapshot';
import { RecurringInvoice } from '../domain/recurring';
import { type RecurringInvoiceDto } from '../contracts/dtos';
import { CreateRecurringInvoiceInputSchema, type CreateRecurringInvoiceInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { discountOf } from './support';
import { loadBuyer, priceDocument, resolveLines } from './document-builder';
import { toRecurringDto } from './dto';
import { orNull, parseInput, writeMeta } from './support';

type Deps = Pick<SalesDeps, 'recurring' | 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>;

/**
 * Schedules invoices for a customer (weekly, monthly, quarterly, yearly). The lines are validated
 * and priced once now, then re-priced at every run with the rates then in force; `autoIssue`
 * issues each run's invoice at once, otherwise it is left as a draft for review.
 */
export class CreateRecurringInvoiceUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(input: CreateRecurringInvoiceInput, ctx: ActorContext): AsyncResult<RecurringInvoiceDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateRecurringInvoiceInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const branch = requireBranch(ctx, v.branchId ?? null);
    if (!branch.ok) return branch;
    const settings = await this.deps.settings.get(orgId.value);
    if (!settings.ok) return settings;
    const buyer = await loadBuyer(this.deps, orgId.value, v.customerId);
    if (!buyer.ok) return buyer;
    const lines = await resolveLines(this.deps, orgId.value, v.lines, settings.value.currency);
    if (!lines.ok) return lines;
    const pos = resolvePlaceOfSupply(orNull(v.placeOfSupplyStateCode), buyer.value.customer, settings.value.supplierStateCode);
    if (!pos.ok) return pos;
    const billDiscount = discountOf(v.billDiscount);
    const dryRun = priceDocument(this.deps, {
      lines: lines.value,
      billDiscount,
      extraDiscounts: [],
      placeOfSupplyStateCode: pos.value,
      reverseCharge: v.reverseCharge ?? false,
      settings: settings.value,
      roundTotal: true,
    });
    if (!dryRun.ok) return dryRun;
    const recurring = RecurringInvoice.create({
      id: asId<'RecurringInvoiceId'>(v.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      name: v.name,
      template: {
        branchId: v.branchId ? asId<'BranchId'>(v.branchId) : null,
        customerId: asId<'CustomerId'>(v.customerId),
        customer: buyer.value.customer,
        placeOfSupplyStateCode: orNull(v.placeOfSupplyStateCode),
        reverseCharge: v.reverseCharge ?? false,
        lines: lines.value,
        billDiscount,
        paymentTermsDays: v.paymentTermsDays === undefined ? settings.value.defaultDueDays : v.paymentTermsDays,
        notes: orNull(v.notes),
        terms: orNull(v.terms),
      },
      schedule: {
        frequency: v.schedule.frequency,
        interval: v.schedule.interval,
        startOn: v.schedule.startOn,
        endOn: orNull(v.schedule.endOn),
        maxRuns: orNull(v.schedule.maxRuns),
      },
      autoIssue: v.autoIssue,
      createdBy: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!recurring.ok) return recurring;
    const saved = await this.deps.recurring.save(recurring.value, null, writeMeta(ctx));
    return saved.ok ? ok(toRecurringDto(saved.value)) : saved;
  }
}
