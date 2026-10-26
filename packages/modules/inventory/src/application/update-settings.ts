import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { type InventorySettingsDto } from '../contracts/dtos';
import {
  UpdateInventorySettingsInputSchema,
  type UpdateInventorySettingsInput,
} from '../contracts/queries';
import { applySettingsPatch } from '../domain/settings';
import { PERMISSIONS, requireAny } from './access';
import { type InventoryDeps } from './deps';
import { toSettingsDto } from './dto';
import { parseInput } from './validate';

/**
 * Changes the valuation method, the negative-stock policy or the expiry horizon
 * (`organization.manage`, optimistic concurrency). A method change re-expresses every position
 * under the new method inside the same transaction (ADR-0063).
 */
export class UpdateInventorySettingsUseCase {
  constructor(private readonly deps: Pick<InventoryDeps, 'settings'>) {}

  async execute(
    input: UpdateInventorySettingsInput,
    ctx: ActorContext,
  ): AsyncResult<InventorySettingsDto> {
    const orgId = requireAny(ctx, [PERMISSIONS.settings]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateInventorySettingsInputSchema, input);
    if (!parsed.ok) return parsed;
    const current = await this.deps.settings.get(orgId.value);
    if (!current.ok) return current;
    const { expectedVersion, ...patch } = parsed.value;
    const next = applySettingsPatch(current.value, patch);
    if (!next.ok) return next;
    const saved = await this.deps.settings.save(next.value, expectedVersion);
    return saved.ok ? ok(toSettingsDto(saved.value)) : saved;
  }
}
