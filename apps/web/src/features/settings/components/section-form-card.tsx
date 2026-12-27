'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { FormRootMessage } from '@pravah/ui-web/components/form';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { useFormState } from 'react-hook-form';

/**
 * The frame of one settings form (rendered inside `<Form>`): title, description, the fields, the
 * root error and a save button that is busy while submitting and idle until something changed.
 */
export function SectionFormCard({
  title,
  description,
  children,
  footerHint,
}: {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  readonly footerHint?: ReactNode;
}) {
  const t = useTranslations('common.actions');
  const { isSubmitting, isDirty } = useFormState();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="grid gap-5">
        {children}
        <FormRootMessage />
      </CardContent>
      <CardFooter className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{footerHint}</p>
        <Button
          type="submit"
          loading={isSubmitting}
          loadingLabel={t('saving')}
          disabled={!isDirty || isSubmitting}
        >
          {t('save')}
        </Button>
      </CardFooter>
    </Card>
  );
}
