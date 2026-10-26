import {
  ok,
  requireActor,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
} from '@pravah/kernel';
import {
  SaveWidgetLayoutInputSchema,
  type SaveWidgetLayoutInput,
  type WidgetLayoutDto,
} from '../contracts/layouts';
import { validateLayout } from '../domain/widget-layout';
import { type ReportingDeps } from './deps';
import { toLayoutDto } from './dto';
import { parseInput } from './validate';

/**
 * Saves the member's rearranged dashboard. Any member may arrange their own dashboard; the
 * layout is theirs alone (RLS: owner only) and optimistic concurrency stops two tabs from
 * silently overwriting each other.
 */
export class SaveWidgetLayoutUseCase {
  constructor(private readonly deps: Pick<ReportingDeps, 'layouts'>) {}

  async execute(input: SaveWidgetLayoutInput, ctx: ActorContext): AsyncResult<WidgetLayoutDto> {
    const user = requireActor(ctx);
    if (!user.ok) return user;
    const org = requireOrganization(ctx);
    if (!org.ok) return org;
    const parsed = parseInput(SaveWidgetLayoutInputSchema, input);
    if (!parsed.ok) return parsed;
    const items = validateLayout(parsed.value.items);
    if (!items.ok) return items;
    const saved = await this.deps.layouts.save(
      user.value,
      org.value,
      items.value,
      parsed.value.expectedVersion,
    );
    return saved.ok ? ok(toLayoutDto(saved.value)) : saved;
  }
}
