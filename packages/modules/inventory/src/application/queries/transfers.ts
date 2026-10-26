import {
  asId,
  err,
  hasBranchAccess,
  normalizePageRequest,
  ok,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import { type PageDto } from '../../contracts/common';
import {
  GetTransferInputSchema,
  ListTransfersInputSchema,
  type GetTransferInput,
  type ListTransfersInput,
  type TransferDto,
} from '../../contracts/transfer';
import { InventoryErrors } from '../../domain/errors';
import { PERMISSIONS, requireAny } from '../access';
import { type InventoryDeps } from '../deps';
import { toPageDto, toTransferDto } from '../dto';
import { parseInput } from '../validate';

/** One transfer with its lines; visible to members with access to either end. */
export class GetTransferQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'transfers'>) {}

  async execute(input: GetTransferInput, ctx: ActorContext): AsyncResult<TransferDto> {
    const orgId = requireAny(ctx, [PERMISSIONS.view]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetTransferInputSchema, input);
    if (!parsed.ok) return parsed;
    const transferId = asId<'StockTransferId'>(parsed.value.transferId);
    const found = await this.deps.transfers.findById(orgId.value, transferId);
    if (!found.ok) return found;
    const transfer = found.value;
    if (
      transfer === null ||
      !(
        hasBranchAccess(ctx, transfer.props.fromLocationId) ||
        hasBranchAccess(ctx, transfer.props.toLocationId)
      )
    ) {
      return err(InventoryErrors.TransferNotFound({ transferId }));
    }
    return ok(toTransferDto(transfer));
  }
}

/** Transfers newest first (keyset `(createdAt, id)`), by status and location. */
export class ListTransfersQuery {
  constructor(private readonly deps: Pick<InventoryDeps, 'transfers'>) {}

  async execute(input: ListTransfersInput, ctx: ActorContext): AsyncResult<PageDto<TransferDto>> {
    const orgId = requireAny(ctx, [PERMISSIONS.view]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListTransfersInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.transfers.list({
      organizationId: orgId.value,
      status: parsed.value.status ?? null,
      locationId:
        parsed.value.locationId === undefined ? null : asId<'BranchId'>(parsed.value.locationId),
      branchIds: ctx.permissions === '*' ? null : ctx.branchIds,
      page: normalizePageRequest({ limit: parsed.value.limit, cursor: parsed.value.cursor }),
    });
    return page.ok ? ok(toPageDto(page.value, toTransferDto)) : page;
  }
}
