import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  type OrderSettingsDto,
  UpdateOrderSettingsInputSchema,
  type UpdateOrderSettingsInput,
} from '../contracts/settings';
import { applySettingsPatch, type OrderSettingsPatch } from '../domain/settings';
import { requireMember } from './access';
import { PERMISSIONS, type OrdersFulfillmentDeps } from './deps';
import { toSettingsDto } from './dto';
import { parseInput } from './validate';

/** Return window, delivery method, proof and OTP policy, radius and delivery slots (versioned). */
export class UpdateOrderSettingsUseCase {
  constructor(private readonly deps: Pick<OrdersFulfillmentDeps, 'settings'>) {}

  async execute(input: UpdateOrderSettingsInput, ctx: ActorContext): AsyncResult<OrderSettingsDto> {
    const orgId = requireMember(ctx, PERMISSIONS.settings);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(UpdateOrderSettingsInputSchema, input);
    if (!parsed.ok) return parsed;
    const current = await this.deps.settings.get(orgId.value);
    if (!current.ok) return current;
    const { expectedVersion, ...rest } = parsed.value;
    if (current.value.version !== expectedVersion) {
      return err(
        CommonErrors.Conflict({
          record: 'order_settings',
          expected: expectedVersion,
          actual: current.value.version,
        }),
      );
    }
    const patch: OrderSettingsPatch = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    );
    const next = applySettingsPatch(current.value, patch);
    if (!next.ok) return next;
    const saved = await this.deps.settings.save(next.value, expectedVersion);
    return saved.ok ? ok(toSettingsDto(saved.value)) : saved;
  }
}
