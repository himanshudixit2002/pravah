import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  IssueDebitNoteInputSchema,
  type DebitNoteDto,
  type IssueDebitNoteInput,
} from '../contracts/settlements';
import { PERMISSIONS, requireManage } from './access';
import { issueDebitNote, type DebitNoteDeps } from './debit-notes';
import { parseInput } from './validate';

/**
 * Issues a debit note (`DN/<fiscal year>/<n>`) against a recorded bill for a price difference, a
 * discount, a shortage or damage, by quantity or by value. Caps: per line quantity and value, and
 * never more than the bill's outstanding amount. Appends `DebitNoteIssued`.
 */
export class IssueDebitNoteUseCase {
  constructor(private readonly deps: DebitNoteDeps) {}

  async execute(input: IssueDebitNoteInput, ctx: ActorContext): AsyncResult<DebitNoteDto> {
    const orgId = requireManage(ctx, PERMISSIONS.purchase);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(IssueDebitNoteInputSchema, input);
    if (!parsed.ok) return parsed;
    return issueDebitNote(this.deps, ctx, orgId.value, {
      ...parsed.value,
      lines: parsed.value.lines.map((l) => ({
        billLineId: l.billLineId,
        quantity: l.quantity ?? null,
        amount: l.amount ?? null,
      })),
      returnGoods: false,
    });
  }
}
