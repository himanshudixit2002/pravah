import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toSnapshotDto } from '../dto';
import { parseInput } from '../validate';
import { type ProductSnapshotDto } from '../../contracts/product';
import { GetSnapshotsInputSchema, type GetSnapshotsInput } from '../../contracts/queries';

/**
 * Freezes product facts for document lines: sales, purchasing and orders call this with the
 * variant ids on a document and store the snapshots, so later catalog edits never rewrite history.
 * Unknown or retired variants are simply absent from the result.
 */
export class GetProductSnapshotsQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'products'>) {}

  async execute(input: GetSnapshotsInput, ctx: ActorContext): AsyncResult<ProductSnapshotDto[]> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(GetSnapshotsInputSchema, input);
    if (!parsed.ok) return parsed;
    const snapshots = await this.deps.products.snapshots(
      member.value,
      [...new Set(parsed.value.variantIds)].map((id) => asId(id)),
    );
    if (!snapshots.ok) return snapshots;
    return ok(snapshots.value.map(toSnapshotDto));
  }
}
