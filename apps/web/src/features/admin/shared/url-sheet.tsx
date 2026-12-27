'use client';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@pravah/ui-web/components/sheet';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTransition, type ReactNode } from 'react';

/**
 * A side sheet whose open state is a query parameter (`?business=<id>`, `?case=<id>`): the
 * server renders its content for the URL, so a detail can be linked to, and closing it removes
 * only that parameter (filters and the current page stay).
 */
export function UrlSheet({
  param,
  title,
  description,
  children,
}: {
  readonly param: string;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}) {
  const tActions = useTranslations('common.actions');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [closing, startTransition] = useTransition();
  const open = searchParams.has(param) && !closing;

  const close = () => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete(param);
    const query = next.toString();
    startTransition(() => {
      router.replace(`${pathname}${query ? `?${query}` : ''}` as Route, { scroll: false });
    });
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <SheetContent
        side="right"
        closeLabel={tActions('close')}
        className="w-full sm:max-w-xl"
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        <div className="mt-4 grid gap-6 pb-6">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
