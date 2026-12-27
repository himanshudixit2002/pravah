'use client';

import { type CustomerDto } from '@pravah/customers';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox, type ComboboxOption } from '@pravah/ui-web/components/combobox';
import { toast } from '@pravah/ui-web/components/toaster';
import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { useActionErrorMessage } from '@/features/sales/common/use-action';
import { searchCustomersAction } from '../server/actions';
import { CustomerFormDialog } from './customer-dialogs';

/** What a document needs of its customer: who, how to reach them, and their GST state. */
export interface PickedCustomer {
  readonly id: string;
  readonly displayName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
}

export function toPickedCustomer(customer: CustomerDto): PickedCustomer {
  return {
    id: customer.id,
    displayName: customer.displayName,
    phone: customer.phone,
    email: customer.email,
    gstin: customer.gstin,
  };
}

/** A registered customer's GST state is the first two digits of their GSTIN. */
export function stateCodeOf(customer: PickedCustomer | null): string | null {
  const code = customer?.gstin?.slice(0, 2) ?? null;
  return code !== null && /^\d{2}$/.test(code) ? code : null;
}

export interface CustomerPickerProps {
  readonly orgSlug: string;
  readonly value: PickedCustomer | null;
  readonly onChange: (customer: PickedCustomer | null) => void;
  readonly canCreate: boolean;
  /** POS creates by phone and gets an existing match back instead of a duplicate error. */
  readonly source?: 'manual' | 'pos';
  readonly id?: string;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
}

/**
 * Type-ahead over the CRM (name, phone or email) with inline create: a new customer is saved
 * through the customers module and selected at once.
 */
export function CustomerPicker({
  orgSlug,
  value,
  onChange,
  canCreate,
  source = 'manual',
  id,
  invalid,
  disabled,
}: CustomerPickerProps) {
  const t = useTranslations('dashboard.customers.picker');
  const messageFor = useActionErrorMessage();
  const [results, setResults] = useState<readonly PickedCustomer[]>([]);
  const [query, setQuery] = useState('');
  const [searching, startSearch] = useTransition();
  const [creating, setCreating] = useState(false);

  const search = (text: string) => {
    setQuery(text);
    const trimmed = text.trim();
    if (trimmed === '') {
      setResults([]);
      return;
    }
    startSearch(async () => {
      const result = await searchCustomersAction({ orgSlug, query: trimmed });
      if (!result.ok) {
        toast.error(messageFor(result.error));
        return;
      }
      setResults(result.data.map(toPickedCustomer));
    });
  };

  const known = value && !results.some((customer) => customer.id === value.id) ? [value] : [];
  const options: ComboboxOption[] = [...known, ...results].map((customer) => ({
    value: customer.id,
    label: customer.displayName,
    description: [customer.phone, customer.email].filter(Boolean).join(' · ') || undefined,
    keywords: [customer.phone ?? '', customer.email ?? ''].filter(Boolean),
  }));

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Combobox
        id={id}
        className="flex-1"
        options={options}
        value={value?.id ?? null}
        onValueChange={(next) =>
          onChange(next === null ? null : ([...known, ...results].find((c) => c.id === next) ?? null))
        }
        onSearch={search}
        searchDebounceMs={250}
        loading={searching}
        invalid={invalid}
        disabled={disabled}
        clearable
        labels={{
          placeholder: t('placeholder'),
          searchPlaceholder: t('search'),
          empty: query.trim() === '' ? t('typeToSearch') : t('noMatch'),
          loading: t('searching'),
          clear: t('clear'),
        }}
      />
      {canCreate ? (
        <>
          <Button
            type="button"
            variant="outline"
            leadingIcon={<UserPlus />}
            disabled={disabled}
            onClick={() => setCreating(true)}
          >
            {t('create')}
          </Button>
          <CustomerFormDialog
            orgSlug={orgSlug}
            mode={{ kind: 'create', source, initialName: /\d/.test(query) ? '' : query.trim() }}
            open={creating}
            onOpenChange={setCreating}
            compact={source === 'pos'}
            onSaved={(customer) => onChange(toPickedCustomer(customer))}
          />
        </>
      ) : null}
    </div>
  );
}
