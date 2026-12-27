'use client';

import { Money } from '@pravah/kernel';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { basisPointsToMultiplier, basisPointsToPercent } from '@/features/rewards/shared/format';
import { rangeKindOf, type ParamDefinition, type ParamSpec } from '../model/catalog';
import { type IssueCode, type BuilderIssue } from '../model/validate';
import { type BuilderOptions } from './builder-options';
import {
  entityOf,
  humanize,
  intDisplayOf,
  isKnownActionType,
  isKnownConditionType,
  isKnownEnumParam,
  isKnownParam,
  knownEnumValue,
  type KNOWN_ENUMS,
  type KnownEnumParam,
} from './vocabulary';

/** Every `enums.<param>.<value>` key of the catalog. */
type EnumKey = {
  [P in KnownEnumParam]: `enums.${P}.${(typeof KNOWN_ENUMS)[P][number]}`;
}[KnownEnumParam];

/** ISO weekday (1 = Monday) → a date in a week that starts on Monday, for `Intl` day names. */
const MONDAY = Date.UTC(2024, 0, 1);

/**
 * Every piece of builder text that depends on the DSL vocabulary: type and parameter labels (with a
 * readable fallback for strategies this build does not know), enum values, weekday names, short
 * parameter summaries for the canvas chips and issue messages.
 */
export function useBuilderText(options: BuilderOptions, currency: string) {
  const t = useTranslations('dashboard.growth.builder');
  const locale = useLocale();
  return useMemo(() => {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    const dayName = (day: number) => weekday.format(new Date(MONDAY + (day - 1) * 86_400_000));
    const money = (minor: string) =>
      /^\d+$/.test(minor) ? Money.of(minor, currency).format({ locale, trimZeroFraction: true }) : minor;

    const conditionLabel = (type: string) =>
      isKnownConditionType(type) ? t(`conditions.${type}.label`) : humanize(type);
    const conditionDescription = (type: string) =>
      isKnownConditionType(type) ? t(`conditions.${type}.description`) : t('custom.description');
    const actionLabel = (type: string) =>
      isKnownActionType(type) ? t(`actions.${type}.label`) : humanize(type);
    const actionDescription = (type: string) =>
      isKnownActionType(type) ? t(`actions.${type}.description`) : t('custom.description');
    const paramLabel = (name: string) => (isKnownParam(name) ? t(`params.${name}`) : humanize(name));
    const enumLabel = (param: string, value: string) => {
      if (isKnownEnumParam(param) && knownEnumValue(param, value)) {
        return t(`enums.${param}.${value}` as EnumKey);
      }
      return humanize(value);
    };

    const entityName = (param: string, id: string) => {
      const kind = entityOf(param);
      const found = kind ? options[kind].find((option) => option.id === id) : undefined;
      return found?.label ?? t('unknownRecord');
    };

    /** One parameter value, short ("₹1,000", "Sat, Sun", "3 products"). */
    const value = (actionType: string, name: string, definition: ParamDefinition, raw: unknown) => {
      switch (definition.kind) {
        case 'money':
          return typeof raw === 'string' ? money(raw) : '';
        case 'int': {
          if (typeof raw !== 'number') return '';
          const display = intDisplayOf(actionType, name);
          if (display === 'percent') return t('values.percent', { value: basisPointsToPercent(raw) });
          if (display === 'multiplier') return t('values.multiplier', { value: basisPointsToMultiplier(raw) });
          return new Intl.NumberFormat(locale).format(raw);
        }
        case 'ints':
          return Array.isArray(raw)
            ? raw
                .filter((day): day is number => typeof day === 'number')
                .map((day) => (name === 'days' ? dayName(day) : String(day)))
                .join(', ')
            : '';
        case 'uuid':
          return typeof raw === 'string' ? entityName(name, raw) : '';
        case 'uuids': {
          if (!Array.isArray(raw)) return '';
          const ids = raw.filter((id): id is string => typeof id === 'string');
          if (ids.length === 1 && ids[0]) return entityName(name, ids[0]);
          return t('values.count', { count: ids.length });
        }
        case 'enum':
          return typeof raw === 'string' ? enumLabel(name, raw) : '';
        case 'enums':
          return Array.isArray(raw)
            ? raw
                .filter((item): item is string => typeof item === 'string')
                .map((item) => enumLabel(name, item))
                .join(', ')
            : '';
        case 'bool':
          return raw === true ? t('values.yes') : t('values.no');
        default:
          return typeof raw === 'string' ? raw : '';
      }
    };

    /** The chips under a canvas node: the range as one phrase, then every other set parameter. */
    const summary = (
      type: string,
      spec: ParamSpec,
      params: Readonly<Record<string, unknown>>,
    ): readonly string[] => {
      const parts: string[] = [];
      const rangeKind = rangeKindOf(spec);
      if (rangeKind !== null) {
        const show = (raw: unknown) =>
          rangeKind === 'money' && typeof raw === 'string'
            ? money(raw)
            : typeof raw === 'number'
              ? new Intl.NumberFormat(locale).format(raw)
              : '';
        for (const bound of ['gte', 'gt', 'lte', 'lt'] as const) {
          if (params[bound] !== undefined) parts.push(t(`range.${bound}`, { value: show(params[bound]) }));
        }
      }
      for (const [name, definition] of Object.entries(spec)) {
        if (rangeKind !== null && ['gte', 'gt', 'lte', 'lt'].includes(name)) continue;
        const raw = params[name];
        if (raw === undefined) continue;
        const shown = value(type, name, definition, raw);
        if (shown !== '') parts.push(`${paramLabel(name)}: ${shown}`);
      }
      return parts;
    };

    const issueMessage = (issue: BuilderIssue): string => {
      const code: IssueCode = issue.code;
      const values = issue.values ?? {};
      if (code === 'server') return t('issues.server', { detail: issue.detail ?? '' });
      if (code === 'one_of') {
        return t('issues.one_of', {
          a: paramLabel(String(values.a ?? '')),
          b: paramLabel(String(values.b ?? '')),
        });
      }
      return t(`issues.${code}`, {
        min: values.min ?? 0,
        max: values.max ?? 0,
        type: String(values.type ?? ''),
      });
    };

    return {
      conditionLabel,
      conditionDescription,
      actionLabel,
      actionDescription,
      paramLabel,
      enumLabel,
      dayName,
      money,
      value,
      summary,
      issueMessage,
    };
  }, [t, locale, currency, options]);
}

export type BuilderText = ReturnType<typeof useBuilderText>;
