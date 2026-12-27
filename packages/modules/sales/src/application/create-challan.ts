import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { DeliveryChallan, type ChallanLine } from '../domain/challan';
import { SalesErrors } from '../domain/errors';
import { type LineSnapshot } from '../domain/line';
import { type ChallanDto } from '../contracts/dtos';
import { CreateChallanInputSchema, type CreateChallanInput } from '../contracts/document-inputs';
import { PERMISSIONS, requireBranch, requireMember } from './access';
import { type SalesDeps } from './deps';
import { loadBuyer, snapshotName } from './document-builder';
import { toChallanDto } from './dto';
import { moneyOf, orNull, parseInput, quantityOf, writeMeta } from './support';

/**
 * Creates and numbers a delivery challan (series `challan`): goods leaving without an invoice for
 * approval, job work or delivery ahead of billing. Challans move no stock and post nothing.
 */
export class CreateChallanUseCase {
  constructor(private readonly deps: Pick<SalesDeps, 'challans' | 'customers' | 'catalog' | 'ids'>) {}

  async execute(input: CreateChallanInput, ctx: ActorContext): AsyncResult<ChallanDto> {
    const orgId = requireMember(ctx, PERMISSIONS.create);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateChallanInputSchema, input);
    if (!parsed.ok) return parsed;
    const branch = requireBranch(ctx, parsed.value.branchId ?? null);
    if (!branch.ok) return branch;
    const buyer = await loadBuyer(this.deps, orgId.value, orNull(parsed.value.customerId));
    if (!buyer.ok) return buyer;
    const variantIds = parsed.value.lines.flatMap((l) => (l.variantId ? [l.variantId] : []));
    const snapshots = new Map<string, LineSnapshot>();
    if (variantIds.length > 0) {
      const found = await this.deps.catalog.snapshots(orgId.value, variantIds);
      if (!found.ok) return found;
      for (const s of found.value) snapshots.set(s.variantId, s);
    }
    const lines: ChallanLine[] = [];
    for (const [i, l] of parsed.value.lines.entries()) {
      const snap = l.variantId ? snapshots.get(l.variantId) : undefined;
      if (l.variantId && snap === undefined) return err(SalesErrors.ProductNotFound({ variantId: l.variantId }));
      lines.push({
        id: this.deps.ids.next(),
        lineNo: i + 1,
        productId: snap?.productId ?? orNull(l.productId),
        variantId: orNull(l.variantId),
        description: l.description ?? (snap ? snapshotName(snap) : ''),
        hsnSac: l.hsnSac !== undefined ? l.hsnSac : (snap?.hsnSac ?? null),
        quantity: quantityOf(l.quantity),
        value: l.value ? moneyOf(l.value) : null,
      });
    }
    const challan = DeliveryChallan.create({
      id: asId<'ChallanId'>(parsed.value.id ?? this.deps.ids.next()),
      organizationId: orgId.value,
      branchId: parsed.value.branchId ? asId<'BranchId'>(parsed.value.branchId) : null,
      purpose: parsed.value.purpose,
      customerId: buyer.value.customerId,
      customer: buyer.value.customer,
      sourceType: orNull(parsed.value.sourceType),
      sourceId: orNull(parsed.value.sourceId),
      lines,
      notes: orNull(parsed.value.notes),
      createdAt: ctx.clock.now(),
      createdBy: ctx.actorId,
    });
    if (!challan.ok) return challan;
    const saved = await this.deps.challans.create(challan.value, writeMeta(ctx));
    return saved.ok ? ok(toChallanDto(saved.value)) : saved;
  }
}
