'use client';

import { type ChartTemplateKey } from '@pravah/accounting';
import { Button } from '@pravah/ui-web/components/button';
import { RadioCard, RadioGroup } from '@pravah/ui-web/components/radio-group';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { initializeChart } from '../server/actions/chart';
import { useActionRunner } from '../shared/use-action';

export interface ChartTemplatePickerProps {
  readonly orgSlug: string;
  readonly templates: readonly {
    readonly key: ChartTemplateKey;
    readonly accountCount: number;
  }[];
  /** The template matching the organisation's business type. */
  readonly suggested: ChartTemplateKey;
}

/**
 * Seeds the chart of accounts from a template per business type. Every template carries the
 * system accounts the automatic postings need; businesses add custom accounts afterwards.
 */
export function ChartTemplatePicker({ orgSlug, templates, suggested }: ChartTemplatePickerProps) {
  const t = useTranslations('dashboard.accounting.chart.templates');
  const [choice, setChoice] = useState<ChartTemplateKey>(suggested);
  const { pending, run } = useActionRunner();
  return (
    <div className="grid gap-4">
      <RadioGroup
        value={choice}
        onValueChange={(value) => setChoice(value as ChartTemplateKey)}
        className="grid gap-3 sm:grid-cols-3"
        aria-label={t('label')}
      >
        {templates.map((template) => (
          <RadioCard
            key={template.key}
            value={template.key}
            title={t(`${template.key}.name`)}
            description={`${t(`${template.key}.description`)} · ${t('accounts', {
              count: template.accountCount,
            })}`}
          />
        ))}
      </RadioGroup>
      <Button
        className="justify-self-start"
        loading={pending}
        onClick={() =>
          run(() => initializeChart({ orgSlug, input: { templateKey: choice } }), {
            success: t('done'),
          })
        }
      >
        {t('action')}
      </Button>
    </div>
  );
}
