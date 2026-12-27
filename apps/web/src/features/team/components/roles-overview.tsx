'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@pravah/ui-web/components/collapsible';
import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { useActionRunner } from '@/features/company/shared/use-action-runner';
import { deleteCustomRole } from '../actions';
import type { RoleSummary } from '../server/load-roles';

function PermissionList({ role }: { readonly role: RoleSummary }) {
  const t = useTranslations('dashboard.company.roles');
  if (role.permissionLabels === null) {
    return <p className="text-sm text-muted-foreground">{t('allPermissions')}</p>;
  }
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button variant="link" size="sm" className="group h-auto px-0" trailingIcon={<ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />}>
          {t('permissionCount', { count: role.permissionLabels.length })}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
          {role.permissionLabels.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function RoleCard({
  role,
  actions,
}: {
  readonly role: RoleSummary;
  readonly actions?: ReactNode;
}) {
  const t = useTranslations('dashboard.company.roles');
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base">{role.name}</CardTitle>
          <Badge variant="outline">{t('members', { count: role.memberCount })}</Badge>
        </div>
        {role.description ? <CardDescription>{role.description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex-1">
        <PermissionList role={role} />
      </CardContent>
      {actions ? <CardFooter className="gap-2">{actions}</CardFooter> : null}
    </Card>
  );
}

/** Built-in roles explained, then the business's own roles with edit and delete. */
export function RolesOverview({
  orgSlug,
  systemRoles,
  customRoles,
  canManage,
  basePath,
}: {
  readonly orgSlug: string;
  readonly systemRoles: readonly RoleSummary[];
  readonly customRoles: readonly RoleSummary[];
  readonly canManage: boolean;
  /** `/app/<slug>/team/roles` */
  readonly basePath: string;
}) {
  const t = useTranslations('dashboard.company.roles');
  const tActions = useTranslations('common.actions');
  const { run } = useActionRunner();
  const [deleting, setDeleting] = useState<RoleSummary | null>(null);

  return (
    <div className="grid gap-10">
      <section className="grid gap-4" aria-labelledby="custom-roles">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="custom-roles" className="font-display text-lg font-semibold">
              {t('customTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('customDescription')}</p>
          </div>
          {canManage ? (
            <Button asChild leadingIcon={<Plus />}>
              <Link href={`${basePath}/new` as Route}>{t('create')}</Link>
            </Button>
          ) : null}
        </div>
        {customRoles.length === 0 ? (
          <EmptyPageState title={t('customEmpty')} description={t('customEmptyHint')} className="py-6 sm:py-8" />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {customRoles.map((role) => (
              <RoleCard
                key={role.id}
                role={role}
                actions={
                  canManage ? (
                    <>
                      <Button asChild variant="outline" size="sm" leadingIcon={<Pencil />}>
                        <Link href={`${basePath}/${role.id}` as Route}>{tActions('edit')}</Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        leadingIcon={<Trash2 />}
                        onClick={() => setDeleting(role)}
                      >
                        {tActions('delete')}
                      </Button>
                    </>
                  ) : undefined
                }
              />
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-4" aria-labelledby="system-roles">
        <div>
          <h2 id="system-roles" className="font-display text-lg font-semibold">
            {t('systemTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('systemDescription')}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {systemRoles.map((role) => (
            <RoleCard key={role.id} role={role} />
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? null : setDeleting(null))}
        title={t('deleteTitle', { name: deleting?.name ?? '' })}
        description={t('deleteHint')}
        confirmLabel={tActions('delete')}
        destructive
        onConfirm={() => {
          const role = deleting;
          if (!role) return;
          run(() => deleteCustomRole({ orgSlug, input: { roleId: role.id } }), {
            success: t('deleted', { name: role.name }),
            onSuccess: () => setDeleting(null),
          });
        }}
      />
    </div>
  );
}
