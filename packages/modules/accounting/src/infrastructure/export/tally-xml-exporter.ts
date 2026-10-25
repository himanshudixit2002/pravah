import { ok, type Result } from '@pravah/kernel';
import { type Account } from '../../domain/account';
import { type Journal } from '../../domain/journal';
import {
  type AccountingExportAdapter,
  type ExportRequest,
  type ExportedFile,
} from '../../domain/ports';

export const TALLY_XML_FORMAT = 'tally-xml';

/** Tally rejects control characters other than tab, newline and carriage return. */
function isXmlSafe(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

/** Escapes text for XML element content. */
export function escapeXml(value: string): string {
  return [...value]
    .filter(isXmlSafe)
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Tally wants dates as YYYYMMDD. */
export function tallyDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

/**
 * Tally Prime / ERP 9 "Vouchers" import envelope: one `<VOUCHER VCHTYPE="Journal">` per posted
 * journal, each line an `ALLLEDGERENTRIES.LIST`. Tally's sign convention: debits are negative
 * amounts with `ISDEEMEDPOSITIVE` Yes, credits positive with No. Ledger names are the account names
 * of our chart; map them in Tally before import.
 *
 * TODO(later-tally-verify): verify against a live Tally import (ledger masters, GST classifications,
 * cost centres) before advertising the export as certified.
 */
export class TallyXmlExporter implements AccountingExportAdapter {
  readonly format = TALLY_XML_FORMAT;

  export(request: ExportRequest): Result<ExportedFile> {
    const names = new Map(request.accounts.map((a) => [a.id, a.name] as const));
    const posted = request.journals.filter((j) => j.isPosted());
    const vouchers = posted.map((journal) => this.voucher(journal, names)).join('\n');
    const content = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<ENVELOPE>',
      '<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>',
      '<BODY><IMPORTDATA>',
      `<REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${escapeXml(request.organizationName)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>`,
      '<REQUESTDATA>',
      vouchers,
      '</REQUESTDATA>',
      '</IMPORTDATA></BODY>',
      '</ENVELOPE>',
    ].join('\n');
    return ok({
      format: this.format,
      fileName: `pravah-journals-${request.from}-to-${request.to}.xml`,
      mediaType: 'application/xml',
      content,
      journalCount: posted.length,
    });
  }

  private voucher(journal: Journal, names: ReadonlyMap<Account['id'], string>): string {
    const p = journal.snapshot();
    const entries = p.lines
      .map((line) => {
        const isDebit = line.debit.isPositive();
        const amount = isDebit ? `-${line.debit.toMajorString()}` : line.credit.toMajorString();
        return [
          '<ALLLEDGERENTRIES.LIST>',
          `<LEDGERNAME>${escapeXml(names.get(line.accountId) ?? line.accountId)}</LEDGERNAME>`,
          `<ISDEEMEDPOSITIVE>${isDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>`,
          `<AMOUNT>${amount}</AMOUNT>`,
          '</ALLLEDGERENTRIES.LIST>',
        ].join('');
      })
      .join('\n');
    return [
      '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
      `<VOUCHER VCHTYPE="Journal" ACTION="Create" OBJVIEW="Accounting Voucher View">`,
      `<DATE>${tallyDate(p.journalDate)}</DATE>`,
      '<VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>',
      `<VOUCHERNUMBER>${escapeXml(p.number ?? p.id)}</VOUCHERNUMBER>`,
      `<REFERENCE>${escapeXml(p.sourceId ?? '')}</REFERENCE>`,
      `<NARRATION>${escapeXml(p.narration)}</NARRATION>`,
      entries,
      '</VOUCHER>',
      '</TALLYMESSAGE>',
    ].join('\n');
  }
}
