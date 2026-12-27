import {
  BLOCKLIST_KINDS,
  REASON_MAX_LENGTH,
  REASON_MIN_LENGTH,
  RISK_RESOLUTIONS,
  normalizeBlocklistValue,
  type BlocklistKind,
  type ResolveRiskSignalInput,
  type RiskSignalDto,
} from '@pravah/platform-admin';
import { z } from 'zod';
import { blockEntrySchema, blockRequestOf, type BlockEntryFormValues } from './blocklist';

/**
 * Triage of one risk signal: resolve it (not abusive, or handled elsewhere) or block the values
 * behind it (1 to 10 blocklist entries) with a note either way. Entries are only checked when the
 * admin chose to block, so switching back to "resolve" never trips over a half-typed value.
 */
export const MAX_BLOCK_ENTRIES = 10;

const RawEntrySchema = z.object({
  kind: z.enum(BLOCKLIST_KINDS),
  value: z.string(),
  expiresOn: z.string(),
});

export function resolveSignalSchema(now: () => Date) {
  const entrySchema = blockEntrySchema(now);
  return z
    .object({
      resolution: z.enum(RISK_RESOLUTIONS),
      note: z.string().trim().min(REASON_MIN_LENGTH, 'REASON_TOO_SHORT').max(REASON_MAX_LENGTH),
      block: z.array(RawEntrySchema).max(MAX_BLOCK_ENTRIES),
    })
    .superRefine((value, issues) => {
      if (value.resolution !== 'blocked') return;
      if (value.block.length === 0) {
        issues.addIssue({ code: 'custom', path: ['block'], message: 'BLOCK_ENTRY_REQUIRED' });
        return;
      }
      value.block.forEach((entry, index) => {
        const parsed = entrySchema.safeParse(entry);
        if (parsed.success) return;
        for (const issue of parsed.error.issues) {
          issues.addIssue({
            code: 'custom',
            path: ['block', index, ...issue.path],
            message: issue.message,
          });
        }
      });
    });
}

export type ResolveSignalFormValues = z.input<ReturnType<typeof resolveSignalSchema>>;

export function resolveSignalInput(
  signalId: string,
  values: ResolveSignalFormValues,
): ResolveRiskSignalInput {
  return {
    signalId,
    resolution: values.resolution,
    note: values.note.trim(),
    block: values.resolution === 'blocked' ? values.block.map(blockRequestOf) : [],
  };
}

/** Detail keys producers use for the values a block would target. */
const DETAIL_KEYS: Readonly<Record<string, BlocklistKind>> = {
  phone: 'phone',
  email: 'email',
  ip: 'ip',
  ipAddress: 'ip',
  device: 'device',
  deviceId: 'device',
  userId: 'user',
};

function isBlocklistKind(value: string): value is BlocklistKind {
  return (BLOCKLIST_KINDS as readonly string[]).includes(value);
}

/**
 * Values worth blocking that the signal already names: its subject when the subject is itself a
 * phone, email, device, IP address or user, and well-known keys of its details. Only values that
 * normalise for their type are offered, each once.
 */
export function suggestedBlockEntries(signal: RiskSignalDto): BlockEntryFormValues[] {
  const candidates: { kind: BlocklistKind; value: string }[] = [];
  if (isBlocklistKind(signal.subjectType)) {
    candidates.push({ kind: signal.subjectType, value: signal.subjectId });
  }
  for (const [key, kind] of Object.entries(DETAIL_KEYS)) {
    const value = signal.details[key];
    if (typeof value === 'string') candidates.push({ kind, value });
  }
  const seen = new Set<string>();
  const entries: BlockEntryFormValues[] = [];
  for (const candidate of candidates) {
    const normalized = normalizeBlocklistValue(candidate.kind, candidate.value);
    if (normalized === null) continue;
    const key = `${candidate.kind}:${normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ kind: candidate.kind, value: candidate.value, expiresOn: '' });
    if (entries.length === MAX_BLOCK_ENTRIES) break;
  }
  return entries;
}
