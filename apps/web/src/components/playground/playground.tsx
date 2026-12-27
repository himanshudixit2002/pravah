'use client';

import { RadioGroup, RadioGroupItem } from '@pravah/ui-web/components/radio-group';
import { Label } from '@pravah/ui-web/components/label';
import {
  playgroundCatalog,
  playgroundGroups,
  type PlaygroundEntry,
} from '@pravah/ui-web/playground/catalog';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/cn';

type ThemeMode = 'both' | 'light' | 'dark';
type Width = 'phone' | 'tablet' | 'full';

const WIDTHS: Readonly<Record<Width, string>> = {
  phone: 'max-w-[375px]',
  tablet: 'max-w-[768px]',
  full: 'max-w-none',
};
const THEME_MODES: readonly ThemeMode[] = ['both', 'light', 'dark'];
const WIDTH_OPTIONS: readonly Width[] = ['phone', 'tablet', 'full'];

function Choice<T extends string>({
  label,
  value,
  options,
  optionLabel,
  onChange,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly T[];
  readonly optionLabel: (option: T) => string;
  readonly onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-3">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden="true" className="text-sm font-medium">
        {label}
      </span>
      <RadioGroup
        value={value}
        onValueChange={(next) => {
          const match = options.find((option) => option === next);
          if (match) onChange(match);
        }}
        className="flex flex-wrap gap-3"
      >
        {options.map((option) => (
          <div key={option} className="flex items-center gap-2">
            <RadioGroupItem value={option} id={`${label}-${option}`} />
            <Label htmlFor={`${label}-${option}`}>{optionLabel(option)}</Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

function EntryCard({
  entry,
  themes,
}: {
  readonly entry: PlaygroundEntry;
  readonly themes: ThemeMode;
}) {
  const t = useTranslations('public.design');
  return (
    <article id={entry.id} className="scroll-mt-24 space-y-3">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-lg font-semibold">{entry.name}</h3>
        <span className="text-xs text-muted-foreground">
          {t('stateCount', { count: entry.states.length })}
        </span>
      </header>
      <div className="space-y-4">
        {entry.states.map((state) => (
          <div key={state.label} className="space-y-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {state.label}
            </p>
            <div className={cn('grid gap-3', themes === 'both' && 'lg:grid-cols-2')}>
              {themes !== 'dark' ? (
                <div
                  className="rounded-xl border border-border bg-background p-5 text-foreground"
                  aria-label={t('light')}
                >
                  {state.render()}
                </div>
              ) : null}
              {themes !== 'light' ? (
                <div
                  className="dark rounded-xl border border-border bg-background p-5 text-foreground"
                  aria-label={t('dark')}
                >
                  {state.render()}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}

/**
 * Every ui-web component in every state, light and dark side by side, at phone, tablet or full
 * width: the review surface for the visual quality bar (SPEC "Design system first").
 */
export function Playground() {
  const t = useTranslations('public.design');
  const [themes, setThemes] = useState<ThemeMode>('both');
  const [width, setWidth] = useState<Width>('full');
  const themeLabel: Record<ThemeMode, string> = {
    both: t('themeBoth'),
    light: t('themeLight'),
    dark: t('themeDark'),
  };
  return (
    <div className="flex flex-col gap-8">
      <div className="sticky top-16 z-20 -mx-4 flex flex-col gap-3 border-b border-border bg-background/90 px-4 py-3 backdrop-blur-md sm:flex-row sm:flex-wrap sm:items-center sm:gap-8">
        <Choice
          label={t('themes')}
          value={themes}
          options={THEME_MODES}
          optionLabel={(mode) => themeLabel[mode]}
          onChange={setThemes}
        />
        <Choice
          label={t('width')}
          value={width}
          options={WIDTH_OPTIONS}
          optionLabel={(option) => t(`widths.${option}`)}
          onChange={setWidth}
        />
      </div>
      <nav aria-label={t('groups')}>
        <ul className="flex flex-wrap gap-2">
          {playgroundGroups.map((group) => (
            <li key={group}>
              <a
                href={`#group-${group}`}
                className="rounded-full border border-border px-3 py-1 text-sm hover:bg-muted"
              >
                {group}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className={cn('mx-auto flex w-full flex-col gap-12', WIDTHS[width])}>
        {playgroundGroups.map((group) => (
          <section key={group} id={`group-${group}`} className="scroll-mt-24 space-y-8">
            <h2 className="font-display text-2xl font-bold tracking-tight">{group}</h2>
            {playgroundCatalog
              .filter((entry) => entry.group === group)
              .map((entry) => (
                <EntryCard key={entry.id} entry={entry} themes={themes} />
              ))}
          </section>
        ))}
      </div>
    </div>
  );
}
