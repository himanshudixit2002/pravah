'use client';

import { useFormState } from '@pravah/ui-web/components/form';
import { CircleAlert } from 'lucide-react';

const CODE = /^[A-Z][A-Z0-9_]+$/;

/**
 * The form's root error: server failures arrive translated, form-level schema rules arrive as a
 * code (`BULK_NOTHING_TO_CHANGE`) that `errorText` translates.
 */
export function RootError({ errorText }: { readonly errorText: (code: string) => string | undefined }) {
  const { errors } = useFormState();
  const message = errors.root?.message;
  if (!message) return null;
  const text = CODE.test(message) ? (errorText(message) ?? message) : message;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{text}</span>
    </div>
  );
}
