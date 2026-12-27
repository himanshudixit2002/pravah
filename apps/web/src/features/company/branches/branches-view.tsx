'use client';

import type { BranchDto } from '@pravah/organizations';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@pravah/ui-web/components/card';
import type { SelectOption } from '@pravah/ui-web/components/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@pravah/ui-web/components/sheet';
import { Clock, MapPin, Pencil, Phone, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useActionRunner } from '../shared/use-action-runner';
import { createBranch, setBranchActive, updateBranch } from './actions';
import { BranchForm } from './branch-form';
import { rangesOf, WEEK } from './hours';

export interface BranchesViewProps {
  readonly orgSlug: string;
  readonly branches: readonly BranchDto[];
  readonly stateOptions: readonly SelectOption[];
  readonly stateNames: Readonly<Record<string, string>>;
  readonly timeZone: string;
}

type Editing = { readonly mode: 'create' } | { readonly mode: 'edit'; readonly branch: BranchDto } | null;

/** Every branch with its address, contact and open days; create, edit, deactivate, reactivate. */
export function BranchesView({ orgSlug, branches, stateOptions, stateNames, timeZone }: BranchesViewProps) {
  const t = useTranslations('dashboard.company.branches');
  const tActions = useTranslations('common.actions');
  const { run } = useActionRunner();
  const [editing, setEditing] = useState<Editing>(null);
  const [toggling, setToggling] = useState<BranchDto | null>(null);
  const editingBranch = editing?.mode === 'edit' ? editing.branch : null;

  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button leadingIcon={<Plus />} onClick={() => setEditing({ mode: 'create' })}>
          {t('add')}
        </Button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {branches.map((branch) => {
          const openDays = WEEK.filter((day) => rangesOf(branch.openingHours, day).length > 0).length;
          const place = [branch.address.city, branch.address.state].filter(Boolean).join(', ');
          return (
            <Card key={branch.id} className={branch.isActive ? undefined : 'opacity-70'}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">{branch.name}</CardTitle>
                  <Badge variant="outline" className="font-mono">
                    {branch.code}
                  </Badge>
                  {branch.isDefault ? <Badge variant="accent">{t('default')}</Badge> : null}
                  {branch.isActive ? null : <Badge variant="warning">{t('inactive')}</Badge>}
                </div>
              </CardHeader>
              <CardContent className="grid gap-2 text-sm text-muted-foreground">
                <p className="flex items-start gap-2">
                  <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {place || t('noAddress')}
                  {branch.latitude !== null ? <span className="sr-only">{t('pinned')}</span> : null}
                </p>
                {branch.phone ? (
                  <p className="flex items-center gap-2">
                    <Phone aria-hidden="true" className="size-4 shrink-0" />
                    {branch.phone}
                  </p>
                ) : null}
                <p className="flex items-center gap-2">
                  <Clock aria-hidden="true" className="size-4 shrink-0" />
                  {openDays === 0 ? t('noHours') : t('openDays', { count: openDays })}
                </p>
              </CardContent>
              <CardFooter className="gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  leadingIcon={<Pencil />}
                  onClick={() => setEditing({ mode: 'edit', branch })}
                >
                  {tActions('edit')}
                </Button>
                {branch.isDefault ? null : (
                  <Button variant="ghost" size="sm" onClick={() => setToggling(branch)}>
                    {branch.isActive ? t('deactivate') : t('reactivate')}
                  </Button>
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>

      <Sheet open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl" closeLabel={tActions('close')}>
          <SheetHeader>
            <SheetTitle>{editingBranch ? t('editTitle', { name: editingBranch.name }) : t('createTitle')}</SheetTitle>
            <SheetDescription>{t('formDescription')}</SheetDescription>
          </SheetHeader>
          {editing ? (
            <div className="px-4 pb-6">
              <BranchForm
                key={editingBranch?.id ?? 'new'}
                branch={editingBranch}
                stateOptions={stateOptions}
                stateNames={stateNames}
                timeZone={timeZone}
                onSave={(payload) =>
                  editingBranch
                    ? updateBranch({
                        orgSlug,
                        input: {
                          branchId: editingBranch.id,
                          expectedVersion: editingBranch.version,
                          name: payload.name,
                          address: payload.address,
                          latitude: payload.latitude,
                          longitude: payload.longitude,
                          phone: payload.phone,
                          email: payload.email,
                          gstin: payload.gstin,
                          openingHours: payload.openingHours,
                        },
                      })
                    : createBranch({ orgSlug, input: payload })
                }
                onDone={() => setEditing(null)}
                onCancel={() => setEditing(null)}
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(open) => (open ? null : setToggling(null))}
        title={
          toggling?.isActive
            ? t('deactivateTitle', { name: toggling.name })
            : t('reactivateTitle', { name: toggling?.name ?? '' })
        }
        description={toggling?.isActive ? t('deactivateHint') : t('reactivateHint')}
        confirmLabel={toggling?.isActive ? t('deactivate') : t('reactivate')}
        destructive={toggling?.isActive ?? false}
        onConfirm={() => {
          const branch = toggling;
          if (!branch) return;
          run(
            () =>
              setBranchActive({
                orgSlug,
                input: { branchId: branch.id, expectedVersion: branch.version },
                active: !branch.isActive,
              }),
            {
              success: branch.isActive
                ? t('deactivated', { name: branch.name })
                : t('reactivated', { name: branch.name }),
              onSuccess: () => setToggling(null),
            },
          );
        }}
      />
    </div>
  );
}
