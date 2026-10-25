import { Money, type BranchId } from '@pravah/kernel';
import { type z } from 'zod';
import { type AccountId } from '../domain/ids';
import { type JournalLineInput } from '../domain/journal-line';
import { type JournalLineInputSchema } from '../contracts/journals';

type ParsedLine = z.output<typeof JournalLineInputSchema>;

/** Contract lines -> domain line inputs (Money and branded ids). */
export function toLineInputs(lines: readonly ParsedLine[]): JournalLineInput[] {
  return lines.map((l) => ({
    accountId: l.accountId as AccountId,
    debit: l.debit === null ? null : Money.fromJSON(l.debit),
    credit: l.credit === null ? null : Money.fromJSON(l.credit),
    branchId: l.branchId as BranchId | null,
    partyType: l.partyType,
    partyId: l.partyId,
    taxType: l.taxType,
    taxRateBasisPoints: l.taxRateBasisPoints === null ? null : BigInt(l.taxRateBasisPoints),
    narration: l.narration,
  }));
}
