import { normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  GetVendorInputSchema,
  ListVendorsInputSchema,
  type GetVendorInput,
  type ListVendorsInput,
  type VendorDto,
  type VendorPageDto,
} from '../../contracts/vendors';
import { requireAny, VIEW_PERMISSIONS, PERMISSIONS } from '../access';
import { type PurchasingDeps } from '../deps';
import { toVendorDto } from '../dto';
import { loadVendor } from '../loaders';
import { parseInput } from '../validate';

/** Vendors who can buy from: purchase managers, accountants (ledger) and expense recorders. */
const VENDOR_READERS = [...VIEW_PERMISSIONS.purchases, PERMISSIONS.expense];

/** Vendors by name (keyset), searchable by name, legal name, GSTIN, phone or email. */
export class ListVendorsQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'vendors'>) {}

  async execute(input: ListVendorsInput, ctx: ActorContext): AsyncResult<VendorPageDto> {
    const orgId = requireAny(ctx, VENDOR_READERS);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListVendorsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = normalizePageRequest(parsed.value);
    const listed = await this.deps.vendors.list({
      organizationId: orgId.value,
      search: parsed.value.search ?? null,
      includeArchived: parsed.value.includeArchived ?? false,
      limit: page.limit,
      cursor: page.cursor ?? null,
    });
    if (!listed.ok) return listed;
    return ok({ items: listed.value.items.map(toVendorDto), nextCursor: listed.value.nextCursor });
  }
}

export class GetVendorQuery {
  constructor(private readonly deps: Pick<PurchasingDeps, 'vendors'>) {}

  async execute(input: GetVendorInput, ctx: ActorContext): AsyncResult<VendorDto> {
    const orgId = requireAny(ctx, VENDOR_READERS);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetVendorInputSchema, input);
    if (!parsed.ok) return parsed;
    const vendor = await loadVendor(this.deps, orgId.value, parsed.value.vendorId);
    return vendor.ok ? ok(toVendorDto(vendor.value)) : vendor;
  }
}
