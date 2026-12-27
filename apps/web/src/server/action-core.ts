import { type DomainError, type Result } from '@pravah/kernel';
import { type z } from 'zod';
import {
  fieldErrorsFromDomainDetails,
  fieldErrorsFromIssues,
  translateErrorCode,
  type ErrorTranslator,
} from '@/i18n/errors';
import { type ActionError, type ActionResult } from '@/lib/actions/action-result';

/**
 * The framework-free core of `defineAction`, so its behaviour is unit-tested without Next.js.
 * `src/server/action.ts` supplies the real runtime (next-intl, the container, the error reporter).
 */
export interface ActionRuntime<TContext> {
  /** The `errors` translator for the request's locale. */
  readonly translator: () => Promise<ErrorTranslator>;
  /** Handed to every handler: how it reaches the actor and the container. */
  readonly context: () => TContext;
  /** Sends an unexpected failure to logs and error tracking. */
  readonly report: (error: unknown, details: { readonly action: string }) => void;
  /** Re-throws Next.js control flow (`redirect()`, `notFound()`) so it is never swallowed. */
  readonly rethrowControlFlow: (error: unknown) => void;
}

export type ActionHandler<TInput, TOutput, TContext> = (
  input: TInput,
  context: TContext,
) => Promise<Result<TOutput, DomainError>>;

export interface DefineActionOptions {
  /** Shows up in logs and error reports; defaults to "server-action". */
  readonly name?: string;
}

export function domainErrorToActionError(error: DomainError, t: ErrorTranslator): ActionError {
  const message = translateErrorCode(t, error.code);
  return {
    code: error.code,
    message,
    fieldErrors: fieldErrorsFromDomainDetails(error.details, message, t),
  };
}

export function createActionFactory<TContext>(runtime: () => ActionRuntime<TContext>) {
  /**
   * Wraps a handler as a Server Action: validates the input with the Zod schema, runs the handler
   * with the request context and turns its `Result` into an `ActionResult` with translated
   * messages. Unexpected exceptions become `UNEXPECTED` and are reported; `redirect()` and
   * `notFound()` pass through.
   */
  return function defineAction<TSchema extends z.ZodType, TOutput>(
    schema: TSchema,
    handler: ActionHandler<z.output<TSchema>, TOutput, TContext>,
    options: DefineActionOptions = {},
  ): (input: z.input<TSchema>) => Promise<ActionResult<TOutput>> {
    return async (input) => {
      const { translator, context, report, rethrowControlFlow } = runtime();
      const parsed = schema.safeParse(input, { reportInput: true });
      if (!parsed.success) {
        const t = await translator();
        return {
          ok: false,
          error: {
            code: 'VALIDATION_FAILED',
            message: translateErrorCode(t, 'VALIDATION_FAILED'),
            fieldErrors: fieldErrorsFromIssues(parsed.error.issues, t),
          },
        };
      }
      try {
        const result = await handler(parsed.data, context());
        if (result.ok) return { ok: true, data: result.value };
        return { ok: false, error: domainErrorToActionError(result.error, await translator()) };
      } catch (error) {
        rethrowControlFlow(error);
        report(error, { action: options.name ?? 'server-action' });
        const t = await translator();
        return {
          ok: false,
          error: {
            code: 'UNEXPECTED',
            message: translateErrorCode(t, 'UNEXPECTED'),
            fieldErrors: {},
          },
        };
      }
    };
  };
}
