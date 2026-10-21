/**
 * Expected failures are values, not exceptions. A DomainError travels inside a `Result` and maps to a
 * stable `code` that the UI translates into a friendly message. Only unexpected failures throw.
 */
export interface DomainErrorProps<C extends string = string> {
  readonly code: C;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>> | undefined;
  readonly cause?: unknown;
}

export class DomainError<C extends string = string> {
  readonly kind = 'DomainError' as const;
  readonly code: C;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly cause: unknown;

  constructor(props: DomainErrorProps<C>) {
    this.code = props.code;
    this.message = props.message;
    this.details = props.details ?? {};
    this.cause = props.cause;
  }

  is<K extends string>(code: K): this is DomainError<K> {
    return (this.code as string) === code;
  }

  withDetails(details: Readonly<Record<string, unknown>>): DomainError<C> {
    return new DomainError({
      code: this.code,
      message: this.message,
      details: { ...this.details, ...details },
      cause: this.cause,
    });
  }

  toJSON(): { code: C; message: string; details: Readonly<Record<string, unknown>> } {
    return { code: this.code, message: this.message, details: this.details };
  }

  toString(): string {
    return `${this.code}: ${this.message}`;
  }
}

export function isDomainError(value: unknown): value is DomainError {
  return (
    value instanceof DomainError ||
    (typeof value === 'object' &&
      value !== null &&
      (value as { kind?: unknown }).kind === 'DomainError')
  );
}

export type ErrorFactory<C extends string> = (
  details?: Readonly<Record<string, unknown>>,
  message?: string,
) => DomainError<C>;

/** Declares a reusable error with a stable code: `const InvoiceNotFound = defineError('INVOICE_NOT_FOUND', 'Invoice not found')`. */
export function defineError<C extends string>(
  code: C,
  defaultMessage: string,
): ErrorFactory<C> & { readonly code: C } {
  const factory = ((details, message) =>
    new DomainError({ code, message: message ?? defaultMessage, details })) as ErrorFactory<C> & {
    code: C;
  };
  (factory as { code: C }).code = code;
  return factory;
}

/** Errors every module shares. Modules define their own, more specific errors on top. */
export const CommonErrors = {
  NotFound: defineError('NOT_FOUND', 'The requested record was not found'),
  Forbidden: defineError('FORBIDDEN', 'You do not have permission to do this'),
  Unauthenticated: defineError('UNAUTHENTICATED', 'Sign in to continue'),
  ValidationFailed: defineError('VALIDATION_FAILED', 'Some fields are invalid'),
  Conflict: defineError(
    'CONFLICT',
    'This record changed since you loaded it; refresh and try again',
  ),
  LimitExceeded: defineError('LIMIT_EXCEEDED', 'Your plan limit has been reached'),
  FeatureNotInPlan: defineError('FEATURE_NOT_IN_PLAN', 'This feature is not included in your plan'),
  InvalidStateTransition: defineError(
    'INVALID_STATE_TRANSITION',
    'This action is not allowed in the current state',
  ),
  DuplicateRequest: defineError('DUPLICATE_REQUEST', 'This request was already processed'),
  Unexpected: defineError('UNEXPECTED', 'Something went wrong; please try again'),
} as const;
