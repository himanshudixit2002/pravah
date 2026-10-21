'use client';

import {
  createContext,
  forwardRef,
  useContext,
  useId,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { Slot } from 'radix-ui';
import { isDomainError, type DomainError } from '@pravah/kernel';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Controller,
  FormProvider,
  useForm,
  useFormContext,
  useFormState,
  type ControllerProps,
  type FieldPath,
  type FieldValues,
  type Resolver,
  type UseFormProps,
  type UseFormReturn,
} from 'react-hook-form';
import type { z } from 'zod';
import { CircleAlert } from 'lucide-react';
import { cn } from '../lib/cn';
import { Label, type LabelProps } from './label';

export { useFormContext, useFormState, useWatch, useFieldArray } from 'react-hook-form';
export type { UseFormReturn, FieldValues, FieldPath } from 'react-hook-form';

/** Translator for stable DomainError codes: receives the code and the error's details. */
export type ErrorTranslator = (
  code: string,
  details: Readonly<Record<string, unknown>>,
) => string | undefined;

/** Any object schema: the form's field values are its input type, `handleSubmit` receives its output. */
export type FormSchema = z.ZodType<FieldValues, FieldValues>;

export interface UseZodFormOptions<TSchema extends FormSchema> extends Omit<
  UseFormProps<z.input<TSchema>, unknown, z.output<TSchema>>,
  'resolver'
> {
  schema: TSchema;
}

/** `useForm` wired to a Zod schema: input type for fields, output type for `handleSubmit`. */
export function useZodForm<TSchema extends FormSchema>({
  schema,
  ...options
}: UseZodFormOptions<TSchema>) {
  // The resolver's overloads cannot see through the generic schema; the runtime shape is identical.
  const resolver = zodResolver(schema) as unknown as Resolver<
    z.input<TSchema>,
    unknown,
    z.output<TSchema>
  >;
  return useForm<z.input<TSchema>, unknown, z.output<TSchema>>({
    mode: 'onTouched',
    ...options,
    resolver,
  });
}

export interface FormProps<
  TFieldValues extends FieldValues,
  TTransformed = TFieldValues,
> extends Omit<HTMLAttributes<HTMLFormElement>, 'onSubmit'> {
  form: UseFormReturn<TFieldValues, unknown, TTransformed>;
  onSubmit: (values: TTransformed) => void | Promise<void>;
  children: ReactNode;
}

/** Provides the form context and wires `handleSubmit`; disables native validation bubbles. */
export function Form<TFieldValues extends FieldValues, TTransformed = TFieldValues>({
  form,
  onSubmit,
  children,
  className,
  ...props
}: FormProps<TFieldValues, TTransformed>) {
  return (
    <FormProvider {...form}>
      <form
        noValidate
        className={cn('grid gap-5', className)}
        onSubmit={(event) => {
          void form.handleSubmit((values) => onSubmit(values))(event);
        }}
        {...props}
      >
        {children}
      </form>
    </FormProvider>
  );
}

interface FormFieldContextValue {
  name: string;
}

const FormFieldContext = createContext<FormFieldContextValue | null>(null);

export function FormField<
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
>(props: ControllerProps<TFieldValues, TName>) {
  return (
    <FormFieldContext.Provider value={{ name: props.name }}>
      <Controller {...props} />
    </FormFieldContext.Provider>
  );
}

interface FormItemContextValue {
  id: string;
}

const FormItemContext = createContext<FormItemContextValue | null>(null);

/** Ids and state for the field wrapped by the nearest `FormItem`. */
export function useFormField() {
  const fieldContext = useContext(FormFieldContext);
  const itemContext = useContext(FormItemContext);
  const { getFieldState } = useFormContext();
  const formState = useFormState(fieldContext ? { name: fieldContext.name } : {});
  if (!fieldContext || !itemContext) {
    throw new Error('useFormField must be used within <FormField> and <FormItem>');
  }
  const fieldState = getFieldState(fieldContext.name, formState);
  const { id } = itemContext;
  return {
    id,
    name: fieldContext.name,
    formItemId: `${id}-form-item`,
    formDescriptionId: `${id}-form-item-description`,
    formMessageId: `${id}-form-item-message`,
    ...fieldState,
  };
}

export const FormItem = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    const id = useId();
    return (
      <FormItemContext.Provider value={{ id }}>
        <div ref={ref} className={cn('grid gap-2', className)} {...props} />
      </FormItemContext.Provider>
    );
  },
);
FormItem.displayName = 'FormItem';

export const FormLabel = forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, ...props }, ref) => {
    const { error, formItemId } = useFormField();
    return (
      <Label
        ref={ref}
        className={cn(error && 'text-destructive', className)}
        htmlFor={formItemId}
        {...props}
      />
    );
  },
);
FormLabel.displayName = 'FormLabel';

/** Wraps the input and wires id, aria-describedby and aria-invalid. */
export const FormControl = forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>((props, ref) => {
  const { error, formItemId, formDescriptionId, formMessageId } = useFormField();
  return (
    <Slot.Root
      ref={ref}
      id={formItemId}
      aria-describedby={error ? `${formDescriptionId} ${formMessageId}` : formDescriptionId}
      aria-invalid={Boolean(error)}
      {...props}
    />
  );
});
FormControl.displayName = 'FormControl';

export const FormDescription = forwardRef<
  HTMLParagraphElement,
  HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => {
  const { formDescriptionId } = useFormField();
  return (
    <p
      ref={ref}
      id={formDescriptionId}
      className={cn('text-muted-foreground text-xs', className)}
      {...props}
    />
  );
});
FormDescription.displayName = 'FormDescription';

const CODE_PATTERN = /^[A-Z][A-Z0-9_]+$/;

export interface FormMessageProps extends HTMLAttributes<HTMLParagraphElement> {
  /** Maps a DomainError code found in the field error type/message to translated copy. */
  t?: ErrorTranslator | undefined;
}

export const FormMessage = forwardRef<HTMLParagraphElement, FormMessageProps>(
  ({ className, children, t, ...props }, ref) => {
    const { error, formMessageId } = useFormField();
    const rawMessage = error ? String(error.message ?? '') : '';
    // Either the error type (DomainError code via `applyDomainError`) or a schema message written as a
    // stable key ("NAME_TOO_SHORT") is handed to `t`; anything else renders as-is.
    const code = [error?.type, rawMessage].find(
      (candidate): candidate is string =>
        typeof candidate === 'string' && CODE_PATTERN.test(candidate),
    );
    const translated = code && t ? t(code, {}) : undefined;
    const body = translated ?? (error ? rawMessage : children);
    if (!body) return null;
    return (
      <p
        ref={ref}
        id={formMessageId}
        role="alert"
        className={cn('text-destructive flex items-center gap-1.5 text-xs font-medium', className)}
        {...props}
      >
        <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
        {body}
      </p>
    );
  },
);
FormMessage.displayName = 'FormMessage';

/** Non-field error summary for `root` errors (server failures, conflicts). */
export const FormRootMessage = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => {
    const { errors } = useFormState();
    const message = errors.root?.message;
    if (!message) return null;
    return (
      <div
        ref={ref}
        role="alert"
        className={cn(
          'border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-lg border p-3 text-sm',
          className,
        )}
        {...props}
      >
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{String(message)}</span>
      </div>
    );
  },
);
FormRootMessage.displayName = 'FormRootMessage';

/** The message for a DomainError: translated by `t` when it knows the code, else the error's own message. */
export function domainErrorMessage(error: DomainError, t?: ErrorTranslator): string {
  return t?.(error.code, error.details) ?? error.message;
}

/**
 * Applies a DomainError to a form: when `details.field` names a field it becomes a field error
 * (type = the stable code so `FormMessage` can translate it), otherwise it becomes the root error.
 */
export function applyDomainError<TFieldValues extends FieldValues>(
  form: Pick<UseFormReturn<TFieldValues>, 'setError'>,
  error: unknown,
  t?: ErrorTranslator,
): boolean {
  if (!isDomainError(error)) return false;
  const message = domainErrorMessage(error, t);
  const field = error.details.field;
  if (typeof field === 'string' && field) {
    form.setError(field as FieldPath<TFieldValues>, { type: error.code, message });
    return true;
  }
  const fields = error.details.fields;
  if (fields && typeof fields === 'object') {
    for (const [name, detail] of Object.entries(fields as Record<string, unknown>)) {
      const text = typeof detail === 'string' ? detail : message;
      form.setError(name as FieldPath<TFieldValues>, { type: error.code, message: text });
    }
    return true;
  }
  form.setError('root', { type: error.code, message });
  return true;
}
