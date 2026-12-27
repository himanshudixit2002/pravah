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
 * The message for a failed Server Action. `defineAction` translates codes through the shell's
 * `errors` namespace and falls back to `UNEXPECTED` for codes it does not know yet; platform-admin
 * is not wired into the composition root, so its `ADMIN_*` codes live under `admin.errors` and
 * replace that fallback. Codes the shell knows keep the shell's message.
 */
export function resolveActionErrorMessage(
  error: ActionError,
  shell: Pick<CodeTranslator, 'has'>,
  admin: CodeTranslator,
): string {
  if (shell.has(error.code) || !admin.has(error.code)) return error.message;
  return admin.translate(error.code);
}

/**
 * The same error with its translated message, also on the field messages that carried the
 * fallback text (a domain error that names a field reuses the code's message for it).
 */
export function withResolvedMessages(error: ActionError, message: string): ActionError {
  if (message === error.message) return error;
  const fieldErrors = Object.fromEntries(
    Object.entries(error.fieldErrors).map(([path, messages]) => [
      path,
      messages.map((text) => (text === error.message ? message : text)),
    ]),
  );
  return { ...error, message, fieldErrors };
}
