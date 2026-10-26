import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  CreateVendorInputSchema,
  type CreateVendorInput,
  type VendorDto,
} from '../contracts/vendors';
import { createVendor } from '../domain/vendor';
import { PERMISSIONS, requireManage } from './access';
import { type PurchasingDeps } from './deps';
import { toVendorDto } from './dto';
import { parseInput } from './validate';

/** Adds a vendor: profile, GST identity, payment terms and masked bank details (`purchase.manage`). */
export class CreateVendorUseCase {
  constructor(private readonly deps: Pick<PurchasingDeps, 'vendors' | 'ids'>) {}

  async execute(input: CreateVendorInput, ctx: ActorContext): AsyncResult<VendorDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateVendorInputSchema, input);
    if (!parsed.ok) return parsed;
    const vendor = createVendor({
      id: this.deps.ids.next<'VendorId'>(),
      organizationId: orgId.value,
      fields: parsed.value,
      now: ctx.clock.now(),
    });
    if (!vendor.ok) return vendor;
    const saved = await this.deps.vendors.insert(vendor.value);
    return saved.ok ? ok(toVendorDto(saved.value)) : saved;
  }
}
