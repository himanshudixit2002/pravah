'use client';

import { Checkbox } from '@pravah/ui-web/components/checkbox';
import { Combobox } from '@pravah/ui-web/components/combobox';
import { Input } from '@pravah/ui-web/components/input';
import { MoneyInput } from '@pravah/ui-web/components/money-input';
import { NumberInput } from '@pravah/ui-web/components/number-input';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { useLocale, useTranslations } from 'next-intl';
import { type ParamDefinition } from '../model/catalog';
import { type BuilderOptions } from './builder-options';
import { type BuilderText } from './use-builder-text';
import { entityOf, intDisplayOf } from './vocabulary';

const UNSET = '__unset__';

export interface ParamFieldProps {
  readonly id: string;
  /** The condition or action type (some integers are shown as percentages or multipliers). */
  readonly nodeType: string;
  readonly name: string;
  readonly definition: ParamDefinition;
  readonly value: unknown;
  /** `undefined` clears the parameter. */
  readonly onChange: (value: unknown) => void;
  readonly options: BuilderOptions;
  readonly text: BuilderText;
  readonly currency: string;
  readonly invalid: boolean;
  readonly describedBy?: string | undefined;
}

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function intList(value: unknown): readonly number[] {
  return Array.isArray(value) ? value.filter((item): item is number => Number.isInteger(item)) : [];
}

/** One parameter's editor, generated from its spec (the same spec the server validates against). */
export function ParamField({
  id,
  nodeType,
  name,
  definition,
  value,
  onChange,
  options,
  text,
  currency,
  invalid,
  describedBy,
}: ParamFieldProps) {
  const t = useTranslations('dashboard.growth.builder.fields');
  const locale = useLocale();
  const common = { id, 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined };
  const comboLabels = {
    placeholder: t('choose'),
    searchPlaceholder: t('search'),
    empty: t('noMatches'),
    clear: t('clear'),
    remove: (label: string) => t('remove', { label }),
    selectedCount: (count: number) => t('selected', { count }),
  };

  switch (definition.kind) {
    case 'money':
      return (
        <MoneyInput
          {...common}
          value={typeof value === 'string' && value !== '' ? value : null}
          onValueChange={(minor) => onChange(minor ?? undefined)}
          currency={currency}
          locale={locale}
          padOnBlur={false}
        />
      );
    case 'int': {
      const display = intDisplayOf(nodeType, name);
      const scale = display === 'percent' ? 100 : display === 'multiplier' ? 10_000 : 1;
      const raw = typeof value === 'number' ? value : null;
      return (
        <NumberInput
          {...common}
          value={raw === null ? null : raw / scale}
          onValueChange={(next) => onChange(next === null ? undefined : Math.round(next * scale))}
          min={definition.min / scale}
          max={definition.max / scale}
          precision={display === 'percent' ? 2 : display === 'multiplier' ? 4 : 0}
          unit={display === 'percent' ? '%' : display === 'multiplier' ? '×' : undefined}
          stepper={display === 'plain'}
        />
      );
    }
    case 'quantity':
    case 'time':
    case 'date':
    case 'text':
      return (
        <Input
          {...common}
          type={definition.kind === 'time' ? 'time' : definition.kind === 'date' ? 'date' : 'text'}
          inputMode={definition.kind === 'quantity' ? 'decimal' : undefined}
          value={typeof value === 'string' ? value : ''}
          maxLength={definition.kind === 'text' ? definition.maxLength : undefined}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next.trim() === '' ? undefined : next);
          }}
        />
      );
    case 'bool':
      return (
        <Switch
          id={id}
          aria-describedby={describedBy}
          checked={value === true}
          onCheckedChange={(checked) => onChange(definition.optional && !checked ? undefined : checked)}
          label={value === true ? text.value(nodeType, name, definition, true) : text.value(nodeType, name, definition, false)}
        />
      );
    case 'enum':
      return (
        <SimpleSelect
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          value={typeof value === 'string' ? value : UNSET}
          onValueChange={(next) => onChange(next === UNSET ? undefined : next)}
          options={[
            ...(definition.optional ? [{ value: UNSET, label: t('default') }] : []),
            ...definition.values.map((option) => ({ value: option, label: text.enumLabel(name, option) })),
          ]}
        />
      );
    case 'enums': {
      const selected = stringList(value);
      return (
        <fieldset id={id} aria-describedby={describedBy} className="grid grid-cols-2 gap-2">
          {definition.values.map((option) => (
            <Checkbox
              key={option}
              label={text.enumLabel(name, option)}
              checked={selected.includes(option)}
              onCheckedChange={(checked) => {
                const next = checked === true
                  ? [...selected, option]
                  : selected.filter((item) => item !== option);
                onChange(next.length === 0 ? undefined : definition.values.filter((v) => next.includes(v)));
              }}
            />
          ))}
        </fieldset>
      );
    }
    case 'ints': {
      const selected = intList(value);
      const choices = Array.from(
        { length: definition.max - definition.min + 1 },
        (_, index) => definition.min + index,
      );
      return (
        <div id={id} role="group" aria-describedby={describedBy} className="flex flex-wrap gap-1.5">
          {choices.map((choice) => {
            const on = selected.includes(choice);
            return (
              <button
                key={choice}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const next = on ? selected.filter((item) => item !== choice) : [...selected, choice];
                  onChange(next.length === 0 ? undefined : [...next].sort((a, b) => a - b));
                }}
                className="min-h-9 min-w-11 rounded-md border px-2 text-sm transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
              >
                {name === 'days' ? text.dayName(choice) : choice}
              </button>
            );
          })}
        </div>
      );
    }
    case 'uuid': {
      const entity = entityOf(name);
      if (!entity) {
        return (
          <Input
            {...common}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value.trim() === '' ? undefined : event.target.value.trim())}
          />
        );
      }
      return (
        <Combobox
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          clearable
          options={options[entity].map((option) => ({
            value: option.id,
            label: option.label,
            description: option.hint,
          }))}
          value={typeof value === 'string' ? value : null}
          onValueChange={(next) => onChange(next ?? undefined)}
          labels={{ ...comboLabels, empty: t(`empty.${entity}`) }}
        />
      );
    }
    case 'uuids': {
      const entity = entityOf(name);
      const selected = stringList(value);
      if (!entity) {
        return (
          <Textarea
            {...common}
            rows={3}
            value={selected.join('\n')}
            onChange={(event) => {
              const ids = event.target.value
                .split(/[\s,]+/)
                .map((item) => item.trim())
                .filter((item) => item !== '');
              onChange(ids.length === 0 ? undefined : ids);
            }}
          />
        );
      }
      return (
        <Combobox
          multi
          id={id}
          aria-describedby={describedBy}
          invalid={invalid}
          options={options[entity].map((option) => ({
            value: option.id,
            label: option.label,
            description: option.hint,
          }))}
          value={selected}
          onValueChange={(next) => onChange(next.length === 0 ? undefined : next)}
          labels={{ ...comboLabels, empty: t(`empty.${entity}`) }}
        />
      );
    }
  }
}
