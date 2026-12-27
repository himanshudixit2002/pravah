'use client';

import { Checkbox } from '@pravah/ui-web/components/checkbox';
import { Tooltip, TooltipContent, TooltipTrigger } from '@pravah/ui-web/components/tooltip';
import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { canGrant, groupState, type PermissionGroup } from '../permission-groups';

export interface PermissionGroupSectionProps {
  readonly group: PermissionGroup;
  readonly selected: ReadonlySet<string>;
  readonly granted: '*' | ReadonlySet<string>;
  readonly onToggleGroup: () => void;
  readonly onTogglePermission: (key: string) => void;
}

/** One area of the permission catalog: a tri-state area checkbox and its permissions. */
export function PermissionGroupSection({
  group,
  selected,
  granted,
  onToggleGroup,
  onTogglePermission,
}: PermissionGroupSectionProps) {
  const t = useTranslations('dashboard.company.roles.builder');
  const headingId = useId();
  const state = groupState(group, selected);
  const count = group.permissions.filter((permission) => selected.has(permission.key)).length;
  const anyGrantable = group.permissions.some((permission) => canGrant(granted, permission.key));

  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-border">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3">
        <Checkbox
          checked={state === 'all' ? true : state === 'some' ? 'indeterminate' : false}
          onCheckedChange={onToggleGroup}
          disabled={!anyGrantable}
          aria-label={t('toggleArea', { area: group.label })}
          label={
            <span id={headingId} className="font-semibold">
              {group.label}
            </span>
          }
        />
        <span className="text-xs text-muted-foreground tabular-nums">
          {t('areaCount', { selected: count, total: group.permissions.length })}
        </span>
      </div>
      <ul className="grid gap-1 p-2 sm:grid-cols-2">
        {group.permissions.map((permission) => {
          const allowed = canGrant(granted, permission.key);
          const box = (
            <Checkbox
              checked={selected.has(permission.key)}
              onCheckedChange={() => onTogglePermission(permission.key)}
              disabled={!allowed}
              label={permission.label}
              description={<span className="font-mono text-2xs">{permission.key}</span>}
            />
          );
          return (
            <li key={permission.key} className="flex items-start gap-1 rounded-md px-2 py-1.5">
              {box}
              {allowed ? null : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      aria-label={t('notGrantable')}
                      className="mt-1 text-muted-foreground"
                    >
                      <Lock aria-hidden="true" className="size-3.5" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{t('notGrantable')}</TooltipContent>
                </Tooltip>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
