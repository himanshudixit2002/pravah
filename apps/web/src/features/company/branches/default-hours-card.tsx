'use client';

import type { BranchDto, OpeningHours } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useActionRunner } from '../shared/use-action-runner';
import { updateBranch } from './actions';
import { hoursIssues, toHoursInput } from './hours';
import { OpeningHoursEditor } from './opening-hours-editor';

/**
 * Hours and holidays of the main branch, right on the company page (other branches are edited on
 * the branches page). What customers see on the storefront and the "open now" badge.
 */
export function DefaultHoursCard({
  orgSlug,
  branch,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly branch: BranchDto;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.company.hours');
  const tCommon = useTranslations('dashboard.company.common');
  const tActions = useTranslations('common.actions');
  const { pending, run } = useActionRunner();
  const [hours, setHours] = useState<OpeningHours>(branch.openingHours);
  const [dirty, setDirty] = useState(false);
  const invalid = hoursIssues(hours).length > 0;

  const save = () =>
    run(
      () =>
        updateBranch({
          orgSlug,
          input: {
            branchId: branch.id,
            expectedVersion: branch.version,
            openingHours: toHoursInput(hours),
          },
        }),
      { success: tCommon('saved'), onSuccess: () => setDirty(false) },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{t('description', { branch: branch.name })}</CardDescription>
      </CardHeader>
      <CardContent>
        <OpeningHoursEditor
          value={hours}
          onChange={(next) => {
            setHours(next);
            setDirty(true);
          }}
          timeZone={timeZone}
        />
      </CardContent>
      <CardFooter className="justify-end">
        <Button loading={pending} disabled={!dirty || invalid} onClick={save}>
          {tActions('save')}
        </Button>
      </CardFooter>
    </Card>
  );
}
