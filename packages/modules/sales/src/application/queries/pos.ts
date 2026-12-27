import {
  asId,
  err,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
  type Page,
} from '@pravah/kernel';
import { SalesErrors } from '../../domain/errors';
import { type CashCloseDto, type ProductHitDto } from '../../contracts/dtos';
import {
  DocumentIdInputSchema,
  ListCashSessionsInputSchema,
  SearchPosProductsInputSchema,
  type DocumentIdInput,
  type ListCashSessionsInput,
  type SearchPosProductsInput,
} from '../../contracts/document-inputs';
import { PERMISSIONS, requireAnyMember, requireBranch } from '../access';
import { type SalesDeps } from '../deps';
import { snapshotName } from '../document-builder';
import { moneyDto, toCashCloseDto } from '../dto';
import { parseInput } from '../support';

/** POS fast product search (name, SKU, barcode) or an exact scan, through the catalog. */
export class SearchPosProductsQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'catalog'>) {}

  async execute(input: SearchPosProductsInput, ctx: ActorContext): AsyncResult<ProductHitDto[]> {
    const orgId = requireAnyMember(ctx, [PERMISSIONS.pos, PERMISSIONS.create]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SearchPosProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    if (parsed.value.code !== undefined) {
      const found = await this.deps.catalog.lookupCode(orgId.value, parsed.value.code);
      if (!found.ok) return found;
      const s = found.value;
      if (s === null) return ok([]);
      return ok([
        {
          productId: s.productId,
          variantId: s.variantId,
          name: snapshotName(s),
          variantName: s.variantName,
          sku: s.sku,
          barcode: s.barcode,
          unit: s.unit,
          sellingPrice: s.sellingPrice,
          score: 1,
        },
      ]);
    }
    const hits = await this.deps.catalog.search(orgId.value, parsed.value.query ?? '', parsed.value.limit);
    if (!hits.ok) return hits;
    return ok(hits.value.map((h) => ({ ...h, sellingPrice: moneyDto(h.sellingPrice) })));
  }
}

/** One cash session (open or closed). */
export class GetCashSessionQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'cashSessions'>) {}

  async execute(input: DocumentIdInput, ctx: ActorContext): AsyncResult<CashCloseDto> {
    const orgId = requireAnyMember(ctx, [PERMISSIONS.pos, PERMISSIONS.view]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(DocumentIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.cashSessions.findById(orgId.value, asId(parsed.value.id));
    if (!found.ok) return found;
    if (found.value === null) return err(SalesErrors.CashSessionNotFound({ sessionId: parsed.value.id }));
    const branch = requireBranch(ctx, found.value.snapshot().branchId);
    return branch.ok ? ok(toCashCloseDto(found.value)) : branch;
  }
}

/** Cash sessions, newest first, optionally of one branch. */
export class ListCashSessionsQuery {
  constructor(private readonly deps: Pick<SalesDeps, 'cashSessions'>) {}

  async execute(input: ListCashSessionsInput, ctx: ActorContext): AsyncResult<Page<CashCloseDto>> {
    const orgId = requireAnyMember(ctx, [PERMISSIONS.pos, PERMISSIONS.view]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListCashSessionsInputSchema, input);
    if (!parsed.ok) return parsed;
    const branchId = parsed.value.branchId ?? null;
    const branch = requireBranch(ctx, branchId);
    if (!branch.ok) return branch;
    const page = await this.deps.cashSessions.list(
      orgId.value,
      branchId === null ? null : asId<'BranchId'>(branchId),
      normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    );
    if (!page.ok) return page;
    const visible = page.value.items.filter((s) => requireBranch(ctx, s.snapshot().branchId).ok);
    return ok({ items: visible.map(toCashCloseDto), nextCursor: page.value.nextCursor });
  }
}
