'use client';

import { type DuplicateGroupDto } from '@pravah/customers';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import { GitMerge } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { customerRoutes } from '@/features/sales/common/routes';
import { MergeWizard } from './merge-wizard';

/** Groups of customers with near-identical names, each with a "review and merge" wizard. */
export function DuplicatesView({
  orgSlug,
  groups,
  canManage,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly groups: readonly DuplicateGroupDto[];
  readonly canManage: boolean;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.customers.duplicates');
  const format = useFormatter();
  const [openGroup, setOpenGroup] = useState<number | null>(null);
  const active = openGroup === null ? undefined : groups[openGroup];

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {groups.map((group, index) => (
        <Card key={group.customers.map((customer) => customer.id).join(':')}>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">
              {t('groupTitle', { count: group.customers.length })}
            </CardTitle>
            <Badge variant="outline" size="sm">
              {t('similarity', { score: format.number(group.score, { style: 'percent' }) })}
            </Badge>
          </CardHeader>
          <CardContent className="grid gap-3">
            <ul className="grid gap-2 text-sm">
              {group.customers.map((customer) => (
                <li key={customer.id} className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link
                    href={customerRoutes.customer(orgSlug, customer.id)}
                    className="font-medium hover:underline"
                  >
                    {customer.displayName}
                  </Link>
                  <span className="text-muted-foreground">
                    {[customer.phone, customer.email].filter(Boolean).join(' · ') || t('noContact')}
                  </span>
                </li>
              ))}
            </ul>
            {canManage ? (
              <div className="flex justify-end">
                <Button size="sm" leadingIcon={<GitMerge />} onClick={() => setOpenGroup(index)}>
                  {t('review')}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ))}
      {active ? (
        <MergeWizard
          key={active.customers.map((customer) => customer.id).join(':')}
          orgSlug={orgSlug}
          customers={active.customers}
          open
          onOpenChange={(next) => {
            if (!next) setOpenGroup(null);
          }}
          timeZone={timeZone}
        />
      ) : null}
    </div>
  );
}
