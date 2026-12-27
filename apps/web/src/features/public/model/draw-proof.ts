import { z } from 'zod';

/**
 * The published proof of a completed draw, as the verification page downloads and re-checks it.
 * The shape is the engagement module's `DrawProof` (protocol `pravah-draw-v1`, ADR-0110); this
 * schema only makes sure untrusted JSON has that shape before the module's pure verifier recomputes
 * every hash and the winner list in the browser.
 */
const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const entryId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const participantKey = z.string().regex(/^[0-9a-f]{16}$/);

const EntrySchema = z.object({
  entryId,
  participantKey,
  weight: z.number().int().min(1).max(1000),
});

export const DrawProofSchema = z.object({
  algorithmVersion: z.string().min(1).max(40),
  drawId: z.string().min(1).max(64),
  seedCommitmentHash: hex64,
  serverSeed: hex64,
  entropy: z.string().min(1).max(200),
  committedEntryListHash: hex64,
  entryListHash: hex64,
  digest: hex64,
  onePrizePerParticipant: z.boolean(),
  tiers: z
    .array(
      z.object({
        tierNo: z.number().int().min(1),
        winnerCount: z.number().int().min(1),
        alternateCount: z.number().int().min(0),
      }),
    )
    .min(1),
  entries: z.array(EntrySchema),
  excluded: z.array(EntrySchema.extend({ reason: z.string().max(200) })),
  results: z.array(
    z.object({
      rank: z.number().int().min(1),
      entryId,
      participantKey,
      tierNo: z.number().int().min(1),
      isAlternate: z.boolean(),
    }),
  ),
});
export type DrawProofData = z.infer<typeof DrawProofSchema>;

export type ProofParseResult =
  | { readonly ok: true; readonly proof: DrawProofData }
  | { readonly ok: false; readonly reason: 'not-json' | 'wrong-shape' | 'other-draw' };

/** Parses a proof from text (an uploaded or pasted file) or an already-parsed value. */
export function parseDrawProof(input: unknown, expectedDrawId?: string): ProofParseResult {
  let value: unknown = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, reason: 'not-json' };
    }
  }
  const parsed = DrawProofSchema.safeParse(value);
  if (!parsed.success) return { ok: false, reason: 'wrong-shape' };
  if (expectedDrawId && parsed.data.drawId !== expectedDrawId) return { ok: false, reason: 'other-draw' };
  return { ok: true, proof: parsed.data };
}

/** Pretty JSON for the "download proof" button: the exact data the page verified. */
export function proofFile(proof: DrawProofData): { readonly name: string; readonly body: string } {
  return { name: `pravah-draw-${proof.drawId}-proof.json`, body: `${JSON.stringify(proof, null, 2)}\n` };
}

/** "1a2b3c4d…9f0e": enough of a hash to compare by eye, with the full value in a title. */
export function shortHash(hash: string, edge = 8): string {
  return hash.length <= edge * 2 + 1 ? hash : `${hash.slice(0, edge)}…${hash.slice(-edge)}`;
}

/** Total weight of the entries that took part (each weight is one ticket). */
export function ticketCount(proof: DrawProofData): number {
  return proof.entries.reduce((sum, entry) => sum + entry.weight, 0);
}
