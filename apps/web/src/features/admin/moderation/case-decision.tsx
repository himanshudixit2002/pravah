'use client';

import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ModerationDecisionForm } from './decision-form';

/** The decision form inside the report drawer: a decided report closes the drawer. */
export function CaseDecision({ caseId }: { readonly caseId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const close = () => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete('case');
    const query = next.toString();
    router.replace(`${pathname}${query ? `?${query}` : ''}` as Route, { scroll: false });
  };
  return <ModerationDecisionForm caseId={caseId} onDecided={close} />;
}
