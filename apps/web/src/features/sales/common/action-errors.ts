import { type ActionError } from '@/lib/actions/action-result';

/**
 * A translator that knows some error codes. `has` is declared as a method so next-intl's
 * translators (typed to their own keys) are assignable to it.
 */
export interface CodeTranslator {
  has(code: string): boolean;
  translate(code: string): string;
}

/**
 * The message to show for a failed Server Action. `defineAction` translates codes through the
 * shell's `errors` namespace and falls back to `UNEXPECTED` for codes it does not know yet: the
 * modules these surfaces wait for (sales, orders, payments) are not wired, so their codes are not
 * in `errors`. The surfaces keep those messages in their own namespaces; the first feature
 * translator that knows the code replaces the fallback. Codes the shell knows keep its message.
 */
export function resolveActionErrorMessage(
  error: ActionError,
  shell: Pick<CodeTranslator, 'has'>,
  features: readonly CodeTranslator[],
): string {
  if (shell.has(error.code)) return error.message;
  const feature = features.find((translator) => translator.has(error.code));
  return feature ? feature.translate(error.code) : error.message;
}
