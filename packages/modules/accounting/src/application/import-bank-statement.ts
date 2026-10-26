import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { statementFingerprint } from '../domain/bank';
import { AccountingErrors } from '../domain/errors';
import { type BankAccountId, type FileId } from '../domain/ids';
import {
  ImportBankStatementInputSchema,
  type ImportBankStatementInput,
  type ImportBankStatementOutput,
} from '../contracts/banking';
import { FEATURES, PERMISSIONS, authorizeCommand } from './access';
import { type AccountingDeps } from './deps';
import { toMoneyDto, toStatementImportDto, toStatementLineDto } from './dto';
import { parseInput } from './validate';

type Deps = Pick<
  AccountingDeps,
  'bankAccounts' | 'statements' | 'statementParsers' | 'ids' | 'entitlements'
>;

/**
 * Statement upload (`bank.reconcile`, `accounting.full`). `preview` parses the file and flags rows
 * already imported (fingerprint per bank account); `commit` stores the new rows, and the database
 * deduplicates again on the same fingerprint. CSV is built in; Excel arrives through the
 * `StatementParser` port (`TODO(later-excel-statements)` in the infrastructure).
 */
export class ImportBankStatementUseCase {
  constructor(private readonly deps: Deps) {}

  async execute(
    input: ImportBankStatementInput,
    ctx: ActorContext,
  ): AsyncResult<ImportBankStatementOutput> {
    const orgId = await authorizeCommand(this.deps, ctx, PERMISSIONS.reconcile, FEATURES.full);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ImportBankStatementInputSchema, input);
    if (!parsed.ok) return parsed;
    const p = parsed.value;
    const bank = await this.deps.bankAccounts.findById(
      orgId.value,
      p.bankAccountId as BankAccountId,
    );
    if (!bank.ok) return bank;
    if (bank.value === null)
      return err(AccountingErrors.BankAccountNotFound({ bankAccountId: p.bankAccountId }));
    const parser = this.deps.statementParsers.find((s) => s.formats.includes(p.format));
    if (!parser) return err(AccountingErrors.StatementFormatUnsupported({ format: p.format }));
    const rows = parser.parse({
      content: p.content,
      format: p.format,
      currency: bank.value.currency,
      columns: p.columns,
    });
    if (!rows.ok) return rows;
    const existing = await this.deps.statements.listLines(orgId.value, bank.value.id, {});
    if (!existing.ok) return existing;
    const known = new Set(existing.value.map((l) => l.fingerprint));
    const seenInFile = new Set<string>();
    const preview = rows.value.map((row) => {
      const fingerprint = statementFingerprint(row);
      const isDuplicate = known.has(fingerprint) || seenInFile.has(fingerprint);
      seenInFile.add(fingerprint);
      return { ...row, fingerprint, isDuplicate };
    });
    const fresh = preview.filter((r) => !r.isDuplicate);
    const summary = {
      rows: preview.map((r) => ({
        txnDate: r.txnDate,
        narration: r.narration,
        debit: toMoneyDto(r.debit),
        credit: toMoneyDto(r.credit),
        balance: r.balance === null ? null : toMoneyDto(r.balance),
        fingerprint: r.fingerprint,
        isDuplicate: r.isDuplicate,
      })),
      newRows: fresh.length,
      duplicateRows: preview.length - fresh.length,
    };
    if (p.mode === 'preview') return ok({ mode: 'preview', ...summary, import: null, lines: [] });
    const imported = await this.deps.statements.import({
      importId: this.deps.ids.next<'StatementImportId'>(),
      organizationId: orgId.value,
      bankAccountId: bank.value.id,
      fileId: p.fileId as FileId | null,
      rows: fresh.map((r) => ({
        txnDate: r.txnDate,
        narration: r.narration,
        debit: r.debit,
        credit: r.credit,
        balance: r.balance,
        fingerprint: r.fingerprint,
      })),
      at: ctx.clock.now(),
    });
    if (!imported.ok) return imported;
    return ok({
      mode: 'commit',
      ...summary,
      import: toStatementImportDto(imported.value.import),
      lines: imported.value.lines.map(toStatementLineDto),
    });
  }
}
