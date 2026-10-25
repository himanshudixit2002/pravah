import {
  ok,
  type ActorContext,
  type AsyncResult,
  type CustomerId,
  type OrganizationId,
} from '@pravah/kernel';
import { requireCustomerAccess } from './access';
import { PERMISSION_CUSTOMER_MANAGE, type CustomersDeps } from './deps';
import { parseInput } from './parse-input';
import { type Contact } from '../domain/contact';
import { type Customer } from '../domain/customer';
import { parseImportTable, type ImportRow } from '../domain/import';
import { type ImportUpsertRow } from '../domain/ports';
import {
  ImportCustomersInputSchema,
  type ImportCommitDto,
  type ImportCustomersInput,
  type ImportPreviewDto,
  type ImportPreviewRowDto,
  type ImportResultDto,
} from '../contracts';

/**
 * CSV import in two steps. `preview` parses and validates every row and says what a commit would do
 * (create, update by matching phone/email, or skip as invalid). `commit` upserts the valid rows through
 * `customers_upsert_import`, which runs the whole batch in one transaction with per-row results.
 */
export class ImportCustomersUseCase {
  constructor(private readonly deps: CustomersDeps) {}

  async execute(rawInput: ImportCustomersInput, ctx: ActorContext): AsyncResult<ImportResultDto> {
    const access = requireCustomerAccess(ctx, PERMISSION_CUSTOMER_MANAGE);
    if (!access.ok) return access;
    const parsedInput = parseInput(ImportCustomersInputSchema, rawInput);
    if (!parsedInput.ok) return parsedInput;
    const input = parsedInput.value;
    const table = this.deps.csv.parse(input.csv);
    if (!table.ok) return table;
    const parsed = parseImportTable(table.value, this.deps.config.importMaxRows);
    if (!parsed.ok) return parsed;
    const matches = await this.matchExisting(access.value, parsed.value.rows);
    if (!matches.ok) return matches;
    if (input.mode === 'preview') {
      return ok(buildPreview(parsed.value.rows, matches.value));
    }
    return this.commit(access.value, parsed.value.rows, ctx);
  }

  private async matchExisting(
    organizationId: OrganizationId,
    rows: readonly ImportRow[],
  ): AsyncResult<ReadonlyMap<string, Customer>> {
    const contacts: Contact[] = [];
    for (const row of rows) {
      if (row.profile === null) continue;
      if (row.profile.phone !== null) contacts.push({ type: 'phone', value: row.profile.phone });
      if (row.profile.email !== null) contacts.push({ type: 'email', value: row.profile.email });
    }
    const byContact = new Map<string, Customer>();
    if (contacts.length === 0) return ok(byContact);
    const existing = await this.deps.customers.findByContacts(organizationId, contacts);
    if (!existing.ok) return existing;
    for (const customer of existing.value) {
      const s = customer.snapshot();
      if (s.phone !== null) byContact.set(s.phone, customer);
      if (s.email !== null) byContact.set(s.email, customer);
    }
    return ok(byContact);
  }

  private async commit(
    organizationId: OrganizationId,
    rows: readonly ImportRow[],
    ctx: ActorContext,
  ): AsyncResult<ImportCommitDto> {
    const valid: ImportUpsertRow[] = [];
    const failed: ImportCommitDto['rows'] = [];
    for (const row of rows) {
      if (row.profile === null) {
        failed.push({
          rowNumber: row.rowNumber,
          action: 'failed',
          customerId: null,
          error: row.errors.join('; '),
        });
      } else {
        valid.push({
          rowNumber: row.rowNumber,
          profile: row.profile,
          explicitConsent: row.explicitConsent,
        });
      }
    }
    const results =
      valid.length === 0
        ? ok([])
        : await this.deps.customers.upsertImport(organizationId, valid, {
            actorId: ctx.actorId,
            correlationId: ctx.correlationId,
          });
    if (!results.ok) return results;
    const all = [...results.value, ...failed].sort((a, b) => a.rowNumber - b.rowNumber);
    const count = (action: ImportCommitDto['rows'][number]['action']) =>
      all.filter((r) => r.action === action).length;
    ctx.logger.info('customers imported', {
      created: count('created'),
      updated: count('updated'),
      failed: count('failed'),
    });
    return ok({
      mode: 'commit',
      created: count('created'),
      updated: count('updated'),
      failed: count('failed'),
      rows: all,
    });
  }
}

function matchedId(row: ImportRow, matches: ReadonlyMap<string, Customer>): CustomerId | null {
  if (row.profile === null) return null;
  for (const contact of [row.profile.phone, row.profile.email]) {
    if (contact === null) continue;
    const found = matches.get(contact);
    if (found !== undefined) return found.id;
  }
  return null;
}

export function buildPreview(
  rows: readonly ImportRow[],
  matches: ReadonlyMap<string, Customer>,
): ImportPreviewDto {
  const previewRows: ImportPreviewRowDto[] = rows.map((row) => {
    const matched = matchedId(row, matches);
    return {
      rowNumber: row.rowNumber,
      action: row.profile === null ? 'invalid' : matched === null ? 'create' : 'update',
      displayName: row.profile?.displayName ?? '',
      phone: row.profile?.phone ?? null,
      email: row.profile?.email ?? null,
      matchedCustomerId: matched,
      errors: [...row.errors],
    };
  });
  const count = (action: ImportPreviewRowDto['action']) =>
    previewRows.filter((r) => r.action === action).length;
  return {
    mode: 'preview',
    totalRows: previewRows.length,
    validRows: previewRows.length - count('invalid'),
    invalidRows: count('invalid'),
    toCreate: count('create'),
    toUpdate: count('update'),
    rows: previewRows,
  };
}
