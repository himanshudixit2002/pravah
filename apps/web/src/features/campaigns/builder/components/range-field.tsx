'use client';

import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { type ParamSpec } from '../model/catalog';

type Lower = 'gte' | 'gt';
type Upper = 'lte' | 'lt';
const NONE = 'none';

export interface RangeFieldProps {
  readonly id: string;
  readonly kind: 'money' | 'int';
  readonly spec: ParamSpec;
  readonly params: Readonly<Record<string, unknown>>;
  /** Receives the four bounds (unset ones as `undefined`). */
  readonly onChange: (bounds: Readonly<Record<'gte' | 'gt' | 'lte' | 'lt', unknown>>) => void;
  readonly currency: string;
  readonly invalid: boolean;
  readonly describedBy?: string | undefined;
}

function lowerOf(params: Readonly<Record<string, unknown>>): Lower | null {
  if (params.gte !== undefined) return 'gte';
  if (params.gt !== undefined) return 'gt';
  return null;
}

function upperOf(params: Readonly<Record<string, unknown>>): Upper | null {
  if (params.lte !== undefined) return 'lte';
  if (params.lt !== undefined) return 'lt';
  return null;
}

/**
 * The "between" editor of a range condition (bill total, lifetime spend, visits, days since last
 * purchase): an optional lower bound ("at least" or "more than") and an optional upper bound ("at
 * most" or "below"), written to the DSL's `gte`/`gt`/`lte`/`lt` parameters.
 */
export function RangeField({ id, kind, spec, params, onChange, currency, invalid, describedBy }: RangeFieldProps) {
  const t = useTranslations('dashboard.growth.builder.rangeField');
  const locale = useLocale();
  // an operator picked before its amount is typed has no parameter yet: keep it locally
  const [pickedLower, setPickedLower] = useState<Lower | null>(lowerOf(params));
  const [pickedUpper, setPickedUpper] = useState<Upper | null>(upperOf(params));
  const lower = lowerOf(params) ?? pickedLower;
  const upper = upperOf(params) ?? pickedUpper;
  const bounds = { gte: params.gte, gt: params.gt, lte: params.lte, lt: params.lt };
  const intLimits = spec.gte?.kind === 'int' ? spec.gte : null;

  const setBound = (side: 'lower' | 'upper', op: string, value: unknown) => {
    const next = { ...bounds };
    if (side === 'lower') setPickedLower(op === 'gte' || op === 'gt' ? op : null);
    else setPickedUpper(op === 'lte' || op === 'lt' ? op : null);
    if (side === 'lower') {
      next.gte = undefined;
      next.gt = undefined;
      if (op === 'gte' || op === 'gt') next[op] = value;
    } else {
      next.lte = undefined;
      next.lt = undefined;
      if (op === 'lte' || op === 'lt') next[op] = value;
    }
    onChange(next);
  };

  const valueInput = (side: 'lower' | 'upper', op: string | null, raw: unknown) => {
    const disabled = op === null;
    const inputId = `${id}-${side}`;
    const label = side === 'lower' ? t('lowerValue') : t('upperValue');
    if (kind === 'money') {
      return (
        <MoneyInput
          id={inputId}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          value={typeof raw === 'string' ? raw : null}
          onValueChange={(minor) => setBound(side, op ?? NONE, minor ?? undefined)}
          currency={currency}
          locale={locale}
          padOnBlur={false}
        />
      );
    }
    return (
      <NumberInput
        id={inputId}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        disabled={disabled}
        value={typeof raw === 'number' ? raw : null}
        onValueChange={(value) => setBound(side, op ?? NONE, value ?? undefined)}
        min={intLimits?.min}
        max={intLimits?.max}
        precision={0}
      />
    );
  };

  return (
    <div id={id} className="grid gap-3">
      <div className="grid grid-cols-[minmax(0,9rem)_1fr] gap-2">
        <SimpleSelect
          aria-label={t('lower')}
          value={lower ?? NONE}
          onValueChange={(op) => setBound('lower', op, lower ? bounds[lower] : undefined)}
          options={[
            { value: NONE, label: t('noLower') },
            { value: 'gte', label: t('gte') },
            { value: 'gt', label: t('gt') },
          ]}
        />
        {valueInput('lower', lower, lower ? bounds[lower] : undefined)}
      </div>
      <div className="grid grid-cols-[minmax(0,9rem)_1fr] gap-2">
        <SimpleSelect
          aria-label={t('upper')}
          value={upper ?? NONE}
          onValueChange={(op) => setBound('upper', op, upper ? bounds[upper] : undefined)}
          options={[
            { value: NONE, label: t('noUpper') },
            { value: 'lte', label: t('lte') },
            { value: 'lt', label: t('lt') },
          ]}
        />
        {valueInput('upper', upper, upper ? bounds[upper] : undefined)}
      </div>
    </div>
  );
}
