import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildPartyStatement } from '../../domain/reports';
import {
  PartyStatementInputSchema,
  type PartyStatementDto,
  type PartyStatementInput,
} from '../../contracts/reports';
import { type AccountingDeps } from '../deps';
import { partyEntryDto, toMoneyDto } from '../dto';
import { parseInput } from '../validate';
import { range, reportContext } from './report-base';

type Deps = Pick<AccountingDeps, 'accounts' | 'settings' | 'reports' | 'entitlements'>;

/** Customer or vendor ledger statement with opening, running and closing balances. */
export class GetPartyStatementQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: PartyStatementInput, ctx: ActorContext): AsyncResult<PartyStatementDto> {
    const parsed = parseInput(PartyStatementInputSchema, input);
    if (!parsed.ok) return parsed;
    const c = await reportContext(this.deps, ctx);
    if (!c.ok) return c;
    const r = range(parsed.value);
    const entries = await this.deps.reports.partyEntries(
      c.value.organizationId,
      parsed.value.partyType,
      r.to,
      parsed.value.partyId,
    );
    if (!entries.ok) return entries;
    const statement = buildPartyStatement(
      parsed.value.partyId,
      entries.value,
      r,
      parsed.value.partyType === 'customer',
      c.value.currency,
    );
    return ok({
      partyType: parsed.value.partyType,
      partyId: statement.partyId,
      from: statement.from,
      to: statement.to,
      openingBalance: toMoneyDto(statement.openingBalance),
      lines: statement.lines.map((l) => partyEntryDto(l.entry, l.runningBalance)),
      closingBalance: toMoneyDto(statement.closingBalance),
    });
  }
}
