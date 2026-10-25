import { err, ok, requireOrganization, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { isoDate } from '../../domain/dates';
import { AccountingErrors } from '../../domain/errors';
import { type BankAccountId } from '../../domain/ids';
import { EmptyInputSchema, type EmptyInput } from '../../contracts/common';
import {
  BankAccountIdInputSchema,
  ListStatementLinesInputSchema,
  type BankAccountDto,
  type BankAccountIdInput,
  type ListStatementLinesInput,
  type ReconciliationDto,
  type ReconciliationRuleDto,
  type StatementLineDto,
} from '../../contracts/banking';
import { requireView } from '../access';
import { type AccountingDeps } from '../deps';
import { toBankAccountDto, toReconciliationDto, toRuleDto, toStatementLineDto } from '../dto';
import { parseInput } from '../validate';

type Deps = Pick<AccountingDeps, 'bankAccounts' | 'statements'>;

export class ListBankAccountsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(input: EmptyInput, ctx: ActorContext): AsyncResult<readonly BankAccountDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const banks = await this.deps.bankAccounts.list(orgId.value);
    if (!banks.ok) return banks;
    return ok(banks.value.map(toBankAccountDto));
  }
}

export class ListStatementLinesQuery {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: ListStatementLinesInput,
    ctx: ActorContext,
  ): AsyncResult<readonly StatementLineDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListStatementLinesInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const lines = await this.deps.statements.listLines(
      orgId.value,
      p.bankAccountId as BankAccountId,
      {
        status: p.status,
        from: p.from === undefined ? undefined : isoDate(p.from),
        to: p.to === undefined ? undefined : isoDate(p.to),
      },
    );
    if (!lines.ok) return lines;
    return ok(lines.value.map(toStatementLineDto));
  }
}

export class ListReconciliationRulesQuery {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: EmptyInput,
    ctx: ActorContext,
  ): AsyncResult<readonly ReconciliationRuleDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(EmptyInputSchema, input);
    if (!parsed.ok) return parsed;
    const rules = await this.deps.statements.listRules(orgId.value);
    if (!rules.ok) return rules;
    return ok(rules.value.map(toRuleDto));
  }
}

export class ListReconciliationsQuery {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: BankAccountIdInput,
    ctx: ActorContext,
  ): AsyncResult<readonly ReconciliationDto[]> {
    const allowed = requireView(ctx);
    if (!allowed.ok) return allowed;
    const orgId = requireOrganization(ctx);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(BankAccountIdInputSchema, input);
    if (!parsed.ok) return parsed;
    const bank = await this.deps.bankAccounts.findById(
      orgId.value,
      parsed.value.bankAccountId as BankAccountId,
    );
    if (!bank.ok) return bank;
    if (bank.value === null)
      return err(
        AccountingErrors.BankAccountNotFound({ bankAccountId: parsed.value.bankAccountId }),
      );
    const list = await this.deps.statements.listReconciliations(orgId.value, bank.value.id);
    if (!list.ok) return list;
    const unmatched = await this.deps.statements.listLines(orgId.value, bank.value.id, {
      status: 'unmatched',
    });
    if (!unmatched.ok) return unmatched;
    return ok(
      list.value.map((r) =>
        toReconciliationDto(r, unmatched.value.filter((l) => l.txnDate <= r.statementDate).length),
      ),
    );
  }
}
