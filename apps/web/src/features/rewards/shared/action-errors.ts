import { type ActionError } from '@/lib/actions/action-result';

/** A translator that knows some error codes (next-intl translators adapted to this shape). */
export interface CodeTranslator {
  has(code: string): boolean;
  translate(code: string): string;
}

/**
 * The message for a failed growth Server Action. `defineAction` translates codes through the shell's
 * `errors` namespace and falls back to `UNEXPECTED` for codes it does not know yet; the rewards,
 * engagement and reviews codes live in `dashboard.growth.errors` until the shell adds them (see
 * `apps/web/SHELL_REQUESTS.md`), so for those the feature's message replaces the fallback.
 */
export function resolveGrowthErrorMessage(
  error: ActionError,
  shell: Pick<CodeTranslator, 'has'>,
  growth: CodeTranslator,
): string {
  if (shell.has(error.code) || !growth.has(error.code)) return error.message;
  return growth.translate(error.code);
}
