import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toSnapshotDto } from '../dto';
import { parseInput } from '../validate';
import { type ProductSnapshotDto } from '../../contracts/product';
import { LookupByBarcodeInputSchema, type LookupByBarcodeInput } from '../../contracts/queries';

/** What the POS scanner calls: exact barcode or SKU match on an active variant, as a snapshot. */
export class LookupByBarcodeQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'barcodes'>) {}

  async execute(
    input: LookupByBarcodeInput,
    ctx: ActorContext,
  ): AsyncResult<ProductSnapshotDto | null> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(LookupByBarcodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.barcodes.lookup(member.value, parsed.value.code);
    if (!found.ok) return found;
    return ok(found.value === null ? null : toSnapshotDto(found.value));
  }
}
