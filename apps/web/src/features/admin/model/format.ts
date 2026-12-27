/**
 * Small display helpers for operational data: short ids, durations and JSON payloads. Dates and
 * money go through the shell's formatters (`src/i18n/format.ts`, `MoneyText`) instead.
 */

/** The first block of a UUID: enough to tell rows apart, the full id stays copyable. */
export function shortId(id: string): string {
  return id.slice(0, 8);
}

export interface DurationParts {
  readonly minutes: number;
  readonly seconds: number;
  /** Under one second: shown as "< 1 s". */
  readonly subSecond: boolean;
}

export function durationParts(ms: number): DurationParts {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  return {
    minutes: Math.floor(totalSeconds / 60),
    seconds: totalSeconds % 60,
    subSecond: ms < 1000,
  };
}

/** The payload viewer caps what it renders; the copy button copies the whole payload. */
export const PAYLOAD_PREVIEW_CHARS = 20_000;

export interface PrettyJson {
  readonly text: string;
  readonly full: string;
  readonly truncated: boolean;
}

export function prettyJson(value: unknown, maxChars = PAYLOAD_PREVIEW_CHARS): PrettyJson {
  const full = JSON.stringify(value, null, 2) ?? 'null';
  const truncated = full.length > maxChars;
  return { text: truncated ? full.slice(0, maxChars) : full, full, truncated };
}

/** Seconds as whole minutes and seconds ("4 min 5 s" style parts), for queue ages. */
export function ageParts(seconds: number): DurationParts {
  return durationParts(seconds * 1000);
}
