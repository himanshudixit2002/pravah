import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  UpdateVendorInputSchema,
  type UpdateVendorInput,
  type VendorDto,
} from '../contracts/vendors';
import { updateVendor } from '../domain/vendor';
import { PERMISSIONS, checkVersion, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toVendorDto } from './dto';
import { loadVendor } from './loaders';
import { parseInput } from './validate';

/** Edits a live vendor under optimistic concurrency; omitted fields keep their value. */
export class UpdateVendorUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'vendors'>) {}

  async execute(input: UpdateVendorInput, ctx: ActorContext): AsyncResult<VendorDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateVendorInputSchema, input);
    if (!parsed.ok) return parsed;
    const { vendorId, expectedVersion, ...fields } = parsed.value;
    const vendor = await loadVendor(this.deps, orgId.value, vendorId);
    if (!vendor.ok) return vendor;
    const fresh = checkVersion(vendor.value.version, expectedVersion, 'vendor');
    if (!fresh.ok) return fresh;
    const updated = updateVendor(vendor.value, fields, ctx.clock.now());
    if (!updated.ok) return updated;
    const saved = await this.deps.vendors.save(updated.value);
    return saved.ok ? ok(toVendorDto(saved.value)) : saved;
  }
}
