import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  ArchiveVendorInputSchema,
  type ArchiveVendorInput,
  type VendorDto,
} from '../contracts/vendors';
import { archiveVendor } from '../domain/vendor';
import { PERMISSIONS, checkVersion, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toVendorDto } from './dto';
import { loadVendor } from './loaders';
import { parseInput } from './validate';

/**
 * Soft-deletes a vendor: its documents keep pointing at it and its open bills can still be paid,
 * but no new order, receipt, bill or expense can name it.
 */
export class ArchiveVendorUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'vendors'>) {}

  async execute(input: ArchiveVendorInput, ctx: ActorContext): AsyncResult<VendorDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ArchiveVendorInputSchema, input);
    if (!parsed.ok) return parsed;
    const vendor = await loadVendor(this.deps, orgId.value, parsed.value.vendorId);
    if (!vendor.ok) return vendor;
    const fresh = checkVersion(vendor.value.version, parsed.value.expectedVersion, 'vendor');
    if (!fresh.ok) return fresh;
    if (vendor.value.archivedAt !== null) return ok(toVendorDto(vendor.value));
    const saved = await this.deps.vendors.save(archiveVendor(vendor.value, ctx.clock.now()));
    return saved.ok ? ok(toVendorDto(saved.value)) : saved;
  }
}
