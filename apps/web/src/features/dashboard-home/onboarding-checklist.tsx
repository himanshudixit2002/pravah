import { type OnboardingChecklistDto } from '@pravah/organizations';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Progress,
} from '@pravah/ui-web';
import { CircleCheck, Circle, ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { type Messages } from '@/i18n/messages';
import { dashboardBase } from '@/navigation/dashboard';
import { ONBOARDING_LINKS } from './home-tasks';

type StepKey = keyof Messages['dashboard']['home']['checklist']['steps'];

function isStepKey(key: string): key is StepKey {
  return key in ONBOARDING_LINKS;
}

/** Setup steps with progress until every step is done; each step links to where it is done. */
export async function OnboardingChecklist({
  orgSlug,
  checklist,
}: {
  readonly orgSlug: string;
  readonly checklist: OnboardingChecklistDto;
}) {
  const t = await getTranslations('dashboard.home.checklist');
  const base = dashboardBase(orgSlug);
  const { completed, total, percent } = checklist.progress;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{t('description', { completed, total })}</CardDescription>
        <Progress value={percent} max={100} size="sm" aria-label={t('progress', { percent })} />
      </CardHeader>
      <CardContent>
        <ol className="grid gap-1">
          {checklist.steps.map((step) => {
            const done = step.completedAt !== null;
            const label = isStepKey(step.key) ? t(`steps.${step.key}`) : step.title;
            const href = ONBOARDING_LINKS[step.key];
            const body = (
              <span className="flex items-center gap-3">
                {done ? (
                  <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />
                ) : (
                  <Circle aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                )}
                <span className={done ? 'text-muted-foreground line-through' : 'font-medium'}>{label}</span>
                <span className="sr-only">{done ? t('done') : t('todo')}</span>
                {step.required && !done ? <Badge variant="warning">{t('required')}</Badge> : null}
              </span>
            );
            return (
              <li key={step.key}>
                {href && !done ? (
                  <Link
                    href={`${base}/${href}` as Route}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {body}
                    <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
                  </Link>
                ) : (
                  <div className="px-2 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
