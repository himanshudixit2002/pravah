'use client';

import { SimpleSelect } from '@pravah/ui-web/components/select';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useOptimistic, useTransition } from 'react';
import { selectBranch } from '@/server/actions/branches';

export interface SwitcherBranch {
  readonly id: string;
  readonly name: string;
}

const ALL = 'all';

/**
 * Chooses which branch the dashboard shows. Hidden for single-branch businesses; the choice is
 * applied optimistically and persisted by a Server Action.
 */
export function BranchSwitcher({
  orgSlug,
  branches,
  selectedId,
}: {
  readonly orgSlug: string;
  readonly branches: readonly SwitcherBranch[];
  readonly selectedId: string | null;
}) {
  const t = useTranslations('dashboard.shell.branchSwitcher');
  const [optimisticId, setOptimisticId] = useOptimistic(selectedId);
  const [pending, startTransition] = useTransition();
  if (branches.length < 2) return null;

  const options = [
    { value: ALL, label: t('all') },
    ...branches.map((branch) => ({ value: branch.id, label: branch.name })),
  ];
  const onChange = (value: string) => {
    const branchId = value === ALL ? null : value;
    startTransition(async () => {
      setOptimisticId(branchId);
      const result = await selectBranch({ orgSlug, branchId });
      if (!result.ok) toast.error(result.error.message);
    });
  };

  return (
    <SimpleSelect
      aria-label={t('label')}
      className="w-44"
      value={optimisticId ?? ALL}
      onValueChange={onChange}
      options={options}
      disabled={pending}
    />
  );
}
