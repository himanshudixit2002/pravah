import {
  err,
  normalizePageRequest,
  ok,
  requireOrganization,
  type ActorContext,
  type AsyncResult,
  type BranchId,
  type Page,
} from '@pravah/kernel';
import { isoDate } from '../../domain/dates';
import { AccountingErrors } from '../../domain/errors';
import { type JournalId } from '../../domain/ids';
import {
  GetJournalInputSchema,
  ListJournalsInputSchema,
  type GetJournalInput,
  type JournalDto,
  type ListJournalsInput,
} from '../../contracts/journals';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toJournalDto } from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<AccountingDeps, 'journals'>;

export class GetJournalQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: GetJournalInput, ctx: ActorContext): AsyncResult<JournalDto> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(GetJournalInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.journals.findById(
      orgId.value,
      parsed.value.journalId as JournalId,
    );
    if (!found.ok) return found;
    if (found.value === null)
      return err(AccountingErrors.JournalNotFound({ journalId: parsed.value.journalId }));
    return ok(toJournalDto(found.value));
  }
}

export class ListJournalsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: ListJournalsInput, ctx: ActorContext): AsyncResult<Page<JournalDto>> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListJournalsInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const page = await this.deps.journals.list(
      orgId.value,
      {
        status: p.status,
        from: p.from === undefined ? undefined : isoDate(p.from),
        to: p.to === undefined ? undefined : isoDate(p.to),
        sourceType: p.sourceType,
        branchId: p.branchId as BranchId | undefined,
      },
      normalizePageRequest({ limit: p.limit, cursor: p.cursor }),
    );
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toJournalDto), nextCursor: page.value.nextCursor });
  }
}
